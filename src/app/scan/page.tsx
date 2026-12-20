"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
	Loader2,
	ScanLine,
	Upload,
	AlertTriangle,
	CheckCircle2,
	AlertCircle,
} from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import {
	CameraCapture,
	CaptureSource,
	ContainerSide,
	InspectionRecord,
	InspectionStage,
	RiskLevel,
} from "@/types/cdd";
import { DATASET_IMAGES, DatasetKey } from "@/lib/dataset-images.generated";
import { captureFromDataset } from "@/lib/dataset-captures";
import { ImageFrame } from "@/components/ImageFrame";
import { mapIsoCodeMeta, validateIso6346 } from "@/lib/iso6346";
import { ContainerMark, PageHeader, btn, field, panel } from "@/components/ui";

const API_URL = process.env.NEXT_PUBLIC_OCR_API_URL ?? "http://localhost:4444";

type ScanResult = {
	ok: boolean;
	status: string;
	container_number: string | null;
	container_id: string | null;
	id_valid: boolean;
	iso_code: string | null;
	iso_desc: string | null;
	trailer_plate: string | null;
	plate_state: "read" | "unclear" | "absent";
	confidence: { id: number; tipe: number; plat: number };
	catatan: string;
	cahaya: string;
	waktu: string;
	waktu_proses_ms: number;
	annotated_image: string;
};

const SAMPLE_PRESETS: {
	label: string;
	key: DatasetKey;
	side: ContainerSide;
}[] = [
	{ label: "Maersk, side scan", key: "cam_left", side: "LEFT" },
	{ label: "Blue 45G1, rear end", key: "sample_close", side: "REAR" },
	{ label: "White unit, roof scan", key: "cam_top", side: "TOP" },
	{ label: "TCLU, rear doors", key: "tclu_rear", side: "REAR" },
];

const FILLER: Record<ContainerSide, DatasetKey> = {
	LEFT: "tcnu_left",
	TOP: "tcnu_top",
	RIGHT: "tcnu_right",
	REAR: "tcnu_rear",
};

export default function UploadPhotosPage() {
	const router = useRouter();
	const { addInspection } = useScanner();

	const [containerId, setContainerId] = useState("TLLU 308628 3");
	const [isoCode, setIsoCode] = useState("22G1");
	const [stage, setStage] = useState<InspectionStage>("At Entry");
	const [source, setSource] = useState<CaptureSource>("Mobile Camera");
	const [side, setSide] = useState<ContainerSide>("LEFT");
	const [trailerPlate, setTrailerPlate] = useState("B 8821 KLM");
	const [capturedBy, setCapturedBy] = useState("Divyanshu Singh");
	const [sampleKey, setSampleKey] = useState<DatasetKey | null>("cam_left");
	const [upload, setUpload] = useState<{
		url: string;
		width: number;
		height: number;
	} | null>(null);
	const [scanning, setScanning] = useState(false);
	const [ocrError, setOcrError] = useState<string | null>(null);
	const [ocr, setOcr] = useState<ScanResult | null>(null);
	const [file, setFile] = useState<File | null>(null);

	const isoCheck = useMemo(() => validateIso6346(containerId), [containerId]);
	const isoMeta = useMemo(() => mapIsoCodeMeta(isoCode), [isoCode]);

	const preview = sampleKey
		? DATASET_IMAGES[sampleKey]
		: ocr?.annotated_image
			? {
					url: ocr.annotated_image,
					width: upload?.width ?? 1200,
					height: upload?.height ?? 1600,
				}
			: (upload ?? DATASET_IMAGES.cam_left);

	const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const f = e.target.files?.[0];
		if (!f) return;
		const url = URL.createObjectURL(f);
		const probe = new Image();
		probe.onload = () => {
			setFile(f);
			setUpload({
				url,
				width: probe.naturalWidth,
				height: probe.naturalHeight,
			});
			setSampleKey(null);
			setOcr(null);
			setOcrError(null);
		};
		probe.src = url;
	};

	const handleRunScan = async (e: React.FormEvent) => {
		e.preventDefault();
		setScanning(true);
		setOcrError(null);
		const now = new Date();
		const id = `insp-mob-${now.getTime()}`;
		const reportNumber = `R${now.toISOString().replace(/\D/g, "").slice(0, 14)}`;
		const timestamp = now.toISOString().replace("T", " ").slice(0, 19);
		const cameraId = source === "Mobile Camera" ? "Handheld" : "Batch upload";

		let analysed: CameraCapture;
		let ocrConfidence = 0.968;

		if (sampleKey) {
			const c = captureFromDataset(sampleKey, side, {
				cameraId,
				timestamp,
				firstMarker: 1,
			});
			analysed = {
				...c,
				defects: c.defects.map((d) => ({
					...d,
					id: `${id}-${d.id}`,
					isNewDamage: true,
				})),
			};
		} else if (file) {
			try {
				const fd = new FormData();
				fd.append("file", file);
				const res = await fetch(`${API_URL}/scan`, {
					method: "POST",
					body: fd,
				});
				if (!res.ok) throw new Error(`API ${res.status}`);
				const result: ScanResult = await res.json();
				setOcr(result);

				if (result.container_number) setContainerId(result.container_number);
				if (result.iso_code) setIsoCode(result.iso_code);
				if (result.trailer_plate) setTrailerPlate(result.trailer_plate);
				ocrConfidence = result.confidence.id || ocrConfidence;

				analysed = {
					side,
					cameraId,
					timestamp,
					imageUrl: result.annotated_image,
					width: upload?.width ?? 1200,
					height: upload?.height ?? 1600,
					defects: [],
				};
			} catch (err) {
				setOcrError(
					`OCR server tidak terjangkau (${(err as Error).message}). Data tetap tersimpan manual.`,
				);
				analysed = {
					side,
					cameraId,
					timestamp,
					imageUrl: preview.url,
					width: preview.width,
					height: preview.height,
					defects: [],
				};
			}
		} else {
			analysed = {
				side,
				cameraId,
				timestamp,
				imageUrl: preview.url,
				width: preview.width,
				height: preview.height,
				defects: [],
			};
		}

		const filler = (s: ContainerSide): CameraCapture => ({
			...captureFromDataset(FILLER[s], s, {
				cameraId,
				timestamp,
				firstMarker: 1,
			}),
			defects: [],
		});

		const found = analysed.defects.length;
		const riskLevel: RiskLevel = analysed.defects.some(
			(d) => d.severity === "MAJOR",
		)
			? "HIGH"
			: found > 0
				? "MEDIUM"
				: "LOW";

		const newInspection: InspectionRecord = {
			id,
			reportNumber,
			containerId: isoCheck.isValidFormat
				? isoCheck.normalized
				: containerId.toUpperCase(),
			isoCode: isoCode.toUpperCase(),
			capacity: isoMeta.capacity,
			containerType: isoMeta.containerType,
			stage,
			source,
			gateName:
				source === "Mobile Camera"
					? "Yard inspection bay"
					: "Batch audit queue",
			trailerPlate: trailerPlate.toUpperCase(),
			hazmatStatus: "N/A",
			sealStatus: "Intact",
			riskLevel,
			status: "To Be Reviewed",
			capturedBy,
			contact: "+62 884-0795-323",
			manager: "Pranav Kusuma",
			carrierType: "Standard chassis",
			entryDate: now.toLocaleString("en-GB", {
				dateStyle: "medium",
				timeStyle: "short",
			}),
			surveyDate: now.toLocaleString("en-GB", {
				dateStyle: "medium",
				timeStyle: "short",
			}),
			ocrConfidence,
			syncStatus: "Pending",
			pmsSynced: false,
			wmsSynced: true,
			captures: {
				LEFT: side === "LEFT" ? analysed : filler("LEFT"),
				TOP: side === "TOP" ? analysed : filler("TOP"),
				RIGHT: side === "RIGHT" ? analysed : filler("RIGHT"),
				REAR: side === "REAR" ? analysed : filler("REAR"),
			},
		};

		addInspection(newInspection, {
			id: `al-mob-${now.getTime()}`,
			inspectionId: id,
			containerId: newInspection.containerId,
			title: ocr
				? ocr.ok
					? "OCR auto-filled"
					: "OCR needs review"
				: found > 0
					? "Photo analysed"
					: "Photo saved, no findings yet",
			description: ocr
				? `${ocr.status} — ${ocr.waktu_proses_ms} ms, waktu ${ocr.waktu} WIB`
				: found > 0
					? `Found ${found} damage items on the ${side.toLowerCase()} of ${newInspection.containerId}.`
					: `No detection model is connected yet. Open ${newInspection.containerId} and mark damage by hand.`,
			riskLevel,
			timestamp: "Just now",
			gateName: newInspection.gateName,
			read: false,
		});

		setScanning(false);
		router.push("/");
	};

	return (
		<div className='max-w-6xl mx-auto space-y-5'>
			<PageHeader
				title='Upload photos'
				description='For containers checked in the yard or away from the gate portal. Take a photo of one side, fill in what you can see, and the scanner marks the damage and prices the repair.'
			/>

			<form
				onSubmit={handleRunScan}
				className='grid grid-cols-1 lg:grid-cols-12 gap-5'>
				<div className={`lg:col-span-7 ${panel} p-4 space-y-4`}>
					<ImageFrame
						src={preview.url}
						alt='Photo to analyse'
						width={preview.width}
						height={preview.height}
						rounded='rounded-lg'
					/>

					<label className='flex items-center gap-4 rounded-lg border-2 border-dashed border-line-strong hover:border-harbor bg-yard p-4 cursor-pointer transition-colors focus-within:border-harbor'>
						<span className='w-10 h-10 rounded-md bg-harbor-50 text-harbor flex items-center justify-center shrink-0'>
							<Upload className='w-5 h-5' />
						</span>
						<span>
							<span className='block font-semibold text-ink'>
								Choose a photo
							</span>
							<span className='block text-sm text-ink-3'>
								JPG, PNG or WEBP. One side of the container per photo.
							</span>
						</span>
						<input
							type='file'
							accept='image/*'
							onChange={handleFileChange}
							className='sr-only'
						/>
					</label>

					{ocr && (
						<div
							className={`rounded-lg border p-3 text-sm ${ocr.ok ? "border-ok/40 bg-ok/5 text-ok" : "border-signal/40 bg-signal/5 text-signal-700"}`}>
							<div className='flex items-center gap-2 mb-1'>
								{ocr.ok ? (
									<CheckCircle2 className='w-4 h-4' />
								) : (
									<AlertCircle className='w-4 h-4' />
								)}
								<b>OCR Result:</b> {ocr.status}
							</div>
							<div className='text-xs opacity-80'>
								ID: {ocr.confidence.id.toFixed(2)} · Tipe:{" "}
								{ocr.confidence.tipe.toFixed(2)} · Plat:{" "}
								{ocr.confidence.plat.toFixed(2)} · {ocr.waktu_proses_ms} ms ·{" "}
								{ocr.waktu} WIB
							</div>
						</div>
					)}

					{ocrError && (
						<div className='rounded-lg border border-signal/40 bg-signal/5 p-3 text-sm text-signal-700 flex items-center gap-2'>
							<AlertTriangle className='w-4 h-4' /> {ocrError}
						</div>
					)}

					<div>
						<div className='text-sm text-ink-2 mb-2'>
							No photo at hand? Try a sample.
						</div>
						<div className='grid grid-cols-2 sm:grid-cols-4 gap-2'>
							{SAMPLE_PRESETS.map((preset) => {
								const active = sampleKey === preset.key;
								return (
									<button
										key={preset.label}
										type='button'
										onClick={() => {
											setSampleKey(preset.key);
											setSide(preset.side);
											setOcr(null);
											setFile(null);
										}}
										aria-pressed={active}
										className={`text-left rounded-md overflow-hidden border-2 transition-colors ${active ? "border-harbor" : "border-transparent ring-1 ring-line hover:ring-line-strong"}`}>
										<img
											src={DATASET_IMAGES[preset.key].url}
											alt=''
											className='w-full aspect-[4/3] object-cover'
										/>
										<span
											className={`block px-2 py-1.5 text-xs leading-snug ${active ? "text-harbor font-semibold" : "text-ink-2"}`}>
											{preset.label}
										</span>
									</button>
								);
							})}
						</div>
					</div>
				</div>

				<div className={`lg:col-span-5 ${panel} p-5 space-y-4 self-start`}>
					<div>
						<label
							htmlFor='cid'
							className='block text-sm font-medium text-ink mb-1'>
							Container number
						</label>
						<input
							id='cid'
							value={containerId}
							onChange={(e) => setContainerId(e.target.value)}
							required
							className={field}
							placeholder='e.g. TLLU 308628 3'
						/>
						<div className='mt-2 flex items-center justify-between gap-3 min-h-7'>
							{isoCheck.isValidFormat ? (
								<ContainerMark id={containerId} size='sm' />
							) : (
								<span />
							)}
							<span
								className={`text-sm ${isoCheck.isCheckDigitValid ? "text-ok" : isoCheck.isValidFormat ? "text-signal-700 font-medium" : "text-ink-3"}`}>
								{isoCheck.isCheckDigitValid
									? "Check digit matches"
									: isoCheck.isValidFormat
										? `Last digit should be ${isoCheck.expectedCheckDigit}`
										: "4 letters, then 7 digits"}
							</span>
						</div>
					</div>

					<div className='grid grid-cols-2 gap-3'>
						<div>
							<label
								htmlFor='iso'
								className='block text-sm font-medium text-ink mb-1'>
								ISO code
							</label>
							<input
								id='iso'
								value={isoCode}
								onChange={(e) => setIsoCode(e.target.value)}
								className={field}
							/>
							<div className='mt-1 text-sm text-ink-3'>
								{isoMeta.capacity} {isoMeta.containerType.toLowerCase()}
							</div>
						</div>
						<div>
							<label
								htmlFor='side'
								className='block text-sm font-medium text-ink mb-1'>
								Side in photo
							</label>
							<select
								id='side'
								value={side}
								onChange={(e) => setSide(e.target.value as ContainerSide)}
								className={field}>
								<option value='LEFT'>Left</option>
								<option value='RIGHT'>Right</option>
								<option value='TOP'>Roof</option>
								<option value='REAR'>Rear end</option>
							</select>
						</div>
					</div>

					<div className='grid grid-cols-2 gap-3'>
						<div>
							<label
								htmlFor='stage'
								className='block text-sm font-medium text-ink mb-1'>
								Stage
							</label>
							<select
								id='stage'
								value={stage}
								onChange={(e) => setStage(e.target.value as InspectionStage)}
								className={field}>
								<option value='At Entry'>At entry</option>
								<option value='At Exit'>At exit</option>
								<option value='In Yard'>In yard</option>
							</select>
						</div>
						<div>
							<label
								htmlFor='src'
								className='block text-sm font-medium text-ink mb-1'>
								Taken with
							</label>
							<select
								id='src'
								value={source}
								onChange={(e) => setSource(e.target.value as CaptureSource)}
								className={field}>
								<option value='Mobile Camera'>Phone camera</option>
								<option value='Batch Upload'>CCTV archive</option>
								<option value='Gate CCTV'>Gate CCTV</option>
							</select>
						</div>
					</div>

					<div className='grid grid-cols-2 gap-3'>
						<div>
							<label
								htmlFor='plate'
								className='block text-sm font-medium text-ink mb-1'>
								Trailer plate
							</label>
							<input
								id='plate'
								value={trailerPlate}
								onChange={(e) => setTrailerPlate(e.target.value)}
								className={field}
							/>
						</div>
						<div>
							<label
								htmlFor='by'
								className='block text-sm font-medium text-ink mb-1'>
								Your name
							</label>
							<input
								id='by'
								value={capturedBy}
								onChange={(e) => setCapturedBy(e.target.value)}
								className={field}
							/>
						</div>
					</div>

					<button
						type='submit'
						disabled={scanning}
						className={`${btn.primary} w-full h-11 text-[15px]`}>
						{scanning ? (
							<>
								<Loader2 className='w-4 h-4 animate-spin' />
								Analysing photo…
							</>
						) : (
							<>
								<ScanLine className='w-4 h-4' />
								Analyse photo
							</>
						)}
					</button>
					<p className='text-sm text-ink-3'>
						Container number, ISO code, and trailer plate are auto-filled from
						the photo. You will land on the gate inspection screen ready to
						review.
					</p>
				</div>
			</form>
		</div>
	);
}
