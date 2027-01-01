import asyncio
import os

from veiled.compat import VeiledV10Client
from veiled.errors import HTTPException


async def main() -> None:
    async with VeiledV10Client(os.environ['BOT_TOKEN'], base_url=os.environ['SERVER_URL'] + '/api/v10') as client:
        assert (await client.get_current_user())['id'] == '100001'
        message = await client.create_message('400001', content='contract')
        assert (await client.edit_message('400001', message['id'], content='edited'))['content'] == 'edited'
        await client.delete_message('400001', message['id'])
        assert await client.request('GET', '/test/ratelimit') == {'ok': True}
    async with VeiledV10Client('bad-token', base_url=os.environ['SERVER_URL'] + '/api/v10') as client:
        try:
            await client.get_current_user()
        except HTTPException as error:
            assert error.status == 401
        else:
            raise AssertionError('unauthorized request succeeded')


asyncio.run(main())
