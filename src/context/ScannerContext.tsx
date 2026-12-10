'use client';

import React, { createContext, useContext, useMemo, useState } from 'react';
import {
  AlertEvent,
  CameraStream,
  ContainerSide,
  CurrencyCode,
  DefectItem,
  DefectType,
  DeploymentMode,
  InspectionRecord,
  IntegrationEndpoint,
  MeasureRules,
  RateCard,
  ReviewStatus,
  ViewMode,
} from '@/types/cdd';
import {
  INITIAL_ALERTS,
  INITIAL_INSPECTIONS,
  INITIAL_INTEGRATIONS,
  INITIAL_STREAMS,
} from '@/lib/mock-data';
import { calculateDefectCost, DEFAULT_RATE_CARD } from '@/lib/iso6346';

interface ScannerContextValue {
  inspections: InspectionRecord[];
  activeInspection: InspectionRecord;
  activeInspectionId: string;
  setActiveInspectionId: (id: string) => void;
  activeSide: ContainerSide;
  setActiveSide: (side: ContainerSide) => void;
  activeViewMode: ViewMode;
  setActiveViewMode: (mode: ViewMode) => void;
  alerts: AlertEvent[];
  unreadAlertsCount: number;
  markAlertRead: (id: string) => void;
  markAllAlertsRead: () => void;
  streams: CameraStream[];
  updateStreamFilter: (streamId: string, envFilter: CameraStream['envFilter']) => void;
  toggleStreamCalibration: (streamId: string) => void;
  rateCard: RateCard;
  setCurrency: (currency: CurrencyCode) => void;
  updateRatePerCm2: (type: DefectType, rateIdr: number) => void;
  updateMeasureRules: (rules: MeasureRules) => void;
  deploymentMode: DeploymentMode;
  setDeploymentMode: (mode: DeploymentMode) => void;
  integrations: IntegrationEndpoint[];
  toggleIntegration: (id: string) => void;
  triggerIntegrationTest: (id: string) => void;
  updateInspectionStatus: (id: string, status: ReviewStatus) => void;
  updateInspectionOcr: (id: string, containerId: string, isoCode: string, trailerPlate: string) => void;
  deleteDefect: (inspectionId: string, side: ContainerSide, defectId: string) => void;
  addDefect: (inspectionId: string, side: ContainerSide, defect: DefectItem) => void;
  updateDefect: (inspectionId: string, side: ContainerSide, defectId: string, patch: Partial<DefectItem>) => void;
  addInspection: (inspection: InspectionRecord, alert?: AlertEvent) => void;
  retrySyncInspection: (id: string) => void;
  getInspectionTotals: (inspection: InspectionRecord) => {
    totalAreaCm2: number;
    totalCost: number;
    totalDefects: number;
    newDefectsCount: number;
  };
  getSideTotals: (inspection: InspectionRecord, side: ContainerSide) => {
    areaCm2: number;
    cost: number;
    count: number;
  };
}

const ScannerContext = createContext<ScannerContextValue | null>(null);

export function ScannerProvider({ children }: { children: React.ReactNode }) {
  const [inspections, setInspections] = useState<InspectionRecord[]>(INITIAL_INSPECTIONS);
  const [activeInspectionId, setActiveInspectionId] = useState<string>(INITIAL_INSPECTIONS[0].id);
  const [activeSide, setActiveSide] = useState<ContainerSide>('REAR');
  const [activeViewMode, setActiveViewMode] = useState<ViewMode>('markers');
  const [alerts, setAlerts] = useState<AlertEvent[]>(INITIAL_ALERTS);
  const [streams, setStreams] = useState<CameraStream[]>(INITIAL_STREAMS);
  const [rateCard, setRateCard] = useState<RateCard>(DEFAULT_RATE_CARD);
  const [deploymentMode, setDeploymentMode] = useState<DeploymentMode>('Hybrid Edge-Cloud');
  const [integrations, setIntegrations] = useState<IntegrationEndpoint[]>(INITIAL_INTEGRATIONS);

  const activeInspection = useMemo(() => {
    return inspections.find((item) => item.id === activeInspectionId) ?? inspections[0];
  }, [inspections, activeInspectionId]);

  const unreadAlertsCount = useMemo(
    () => alerts.filter((a) => !a.read).length,
    [alerts]
  );

  const markAlertRead = (id: string) => {
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, read: true } : a)));
  };

  const markAllAlertsRead = () => {
    setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
  };

  const updateStreamFilter = (streamId: string, envFilter: CameraStream['envFilter']) => {
    setStreams((prev) => prev.map((s) => (s.id === streamId ? { ...s, envFilter } : s)));
  };

  const toggleStreamCalibration = (streamId: string) => {
    setStreams((prev) =>
      prev.map((s) => (s.id === streamId ? { ...s, calibrated: !s.calibrated } : s))
    );
  };

  const setCurrency = (currency: CurrencyCode) => {
    setRateCard((prev) => ({ ...prev, currency }));
  };

  const updateRatePerCm2 = (type: DefectType, rateIdr: number) => {
    setRateCard((prev) => ({
      ...prev,
      ratesPerCm2Idr: { ...prev.ratesPerCm2Idr, [type]: Math.max(0, rateIdr) },
    }));
  };

  const updateMeasureRules = (measure: MeasureRules) => {
    setRateCard((prev) => ({ ...prev, measure }));
  };

  const toggleIntegration = (id: string) => {
    setIntegrations((prev) =>
      prev.map((intg) => (intg.id === id ? { ...intg, enabled: !intg.enabled } : intg))
    );
  };

  const triggerIntegrationTest = (id: string) => {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    setIntegrations((prev) =>
      prev.map((intg) =>
        intg.id === id ? { ...intg, lastDelivery: now, lastStatus: 200 } : intg
      )
    );
  };

  const updateInspectionStatus = (id: string, status: ReviewStatus) => {
    setInspections((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item))
    );
  };

  const updateInspectionOcr = (
    id: string,
    containerId: string,
    isoCode: string,
    trailerPlate: string
  ) => {
    setInspections((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, containerId: containerId.toUpperCase(), isoCode: isoCode.toUpperCase(), trailerPlate: trailerPlate.toUpperCase() }
          : item
      )
    );
  };

  const deleteDefect = (inspectionId: string, side: ContainerSide, defectId: string) => {
    setInspections((prev) =>
      prev.map((item) => {
        if (item.id !== inspectionId) return item;
        const capture = item.captures[side];
        return {
          ...item,
          captures: {
            ...item.captures,
            [side]: {
              ...capture,
              defects: capture.defects.filter((d) => d.id !== defectId),
            },
          },
        };
      })
    );
  };

  const addDefect = (inspectionId: string, side: ContainerSide, defect: DefectItem) => {
    setInspections((prev) =>
      prev.map((item) => {
        if (item.id !== inspectionId) return item;
        const capture = item.captures[side];
        return {
          ...item,
          captures: {
            ...item.captures,
            [side]: {
              ...capture,
              defects: [...capture.defects, defect],
            },
          },
        };
      })
    );
  };

  const updateDefect = (inspectionId: string, side: ContainerSide, defectId: string, patch: Partial<DefectItem>) => {
    setInspections((prev) =>
      prev.map((item) => {
        if (item.id !== inspectionId) return item;
        const capture = item.captures[side];
        return {
          ...item,
          captures: {
            ...item.captures,
            [side]: {
              ...capture,
              defects: capture.defects.map((d) => (d.id === defectId ? { ...d, ...patch } : d)),
            },
          },
        };
      })
    );
  };

  const addInspection = (inspection: InspectionRecord, alert?: AlertEvent) => {
    setInspections((prev) => [inspection, ...prev]);
    setActiveInspectionId(inspection.id);
    if (alert) {
      setAlerts((prev) => [alert, ...prev]);
    }
  };

  const retrySyncInspection = (id: string) => {
    setInspections((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, syncStatus: 'Synced', pmsSynced: true, wmsSynced: true }
          : item
      )
    );
  };

  const getSideTotals = (inspection: InspectionRecord, side: ContainerSide) => {
    const defects = inspection.captures[side]?.defects ?? [];
    let areaCm2 = 0;
    let cost = 0;
    for (const d of defects) {
      areaCm2 += d.areaCm2;
      cost += calculateDefectCost(d, rateCard);
    }
    return { areaCm2, cost, count: defects.length };
  };

  const getInspectionTotals = (inspection: InspectionRecord) => {
    const sides: ContainerSide[] = ['LEFT', 'TOP', 'RIGHT', 'REAR'];
    let totalAreaCm2 = 0;
    let totalCost = 0;
    let totalDefects = 0;
    let newDefectsCount = 0;
    for (const side of sides) {
      const defects = inspection.captures[side]?.defects ?? [];
      for (const d of defects) {
        totalAreaCm2 += d.areaCm2;
        totalCost += calculateDefectCost(d, rateCard);
        totalDefects += 1;
        if (d.isNewDamage) newDefectsCount += 1;
      }
    }
    return { totalAreaCm2, totalCost, totalDefects, newDefectsCount };
  };

  return (
    <ScannerContext.Provider
      value={{
        inspections,
        activeInspection,
        activeInspectionId,
        setActiveInspectionId,
        activeSide,
        setActiveSide,
        activeViewMode,
        setActiveViewMode,
        alerts,
        unreadAlertsCount,
        markAlertRead,
        markAllAlertsRead,
        streams,
        updateStreamFilter,
        toggleStreamCalibration,
        rateCard,
        setCurrency,
        updateRatePerCm2,
        updateMeasureRules,
        deploymentMode,
        setDeploymentMode,
        integrations,
        toggleIntegration,
        triggerIntegrationTest,
        updateInspectionStatus,
        updateInspectionOcr,
        deleteDefect,
        addDefect,
        updateDefect,
        addInspection,
        retrySyncInspection,
        getInspectionTotals,
        getSideTotals,
      }}
    >
      {children}
    </ScannerContext.Provider>
  );
}

export function useScanner() {
  const ctx = useContext(ScannerContext);
  if (!ctx) {
    throw new Error('useScanner must be used within a ScannerProvider');
  }
  return ctx;
}
