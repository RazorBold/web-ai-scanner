from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.core.config import settings


def create_pool() -> AsyncConnectionPool:
    return AsyncConnectionPool(
        kwargs={
            "host": settings.db_host,
            "port": settings.db_port,
            "dbname": settings.db_name,
            "user": settings.db_user,
            "password": settings.read_db_password(),
            "connect_timeout": 5,
            "options": "-c search_path=scanner",
            "row_factory": dict_row,
        },
        min_size=1,
        max_size=10,
        timeout=5,
        open=False,
    )


async def check_database(pool: AsyncConnectionPool) -> dict:
    async with pool.connection() as conn:
        cursor = await conn.execute(
            "SELECT current_user AS db_user, current_database() AS db_name"
        )
        return await cursor.fetchone()
