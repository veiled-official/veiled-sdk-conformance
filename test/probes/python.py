import asyncio
import os

from veiled.compat import VeiledV10Client, patch_discord_py
from veiled.errors import HTTPException

if os.environ.get('SDK_PACKAGED') == '1':
    import pathlib
    import veiled

    assert not pathlib.Path(veiled.__file__).resolve().is_relative_to(pathlib.Path(os.environ['SDK_DIR']).resolve())


async def main() -> None:
    async with VeiledV10Client(os.environ['BOT_TOKEN'], base_url=os.environ['SERVER_URL'] + '/api/v10') as client:
        assert (await client.get_current_user())['id'] == '100001'
        assert (await client.get_guild('200001'))['id'] == '200001'
        assert (await client.get_channel('400001'))['id'] == '400001'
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


async def gateway() -> None:
    import discord
    from discord.gateway import DiscordWebSocket
    result = patch_discord_py(
        base_url=os.environ['SERVER_URL'] + '/api/v10',
        gateway_url=os.environ['GATEWAY_URL'],
    )
    assert result.installed
    client = discord.Client(intents=discord.Intents(guilds=True))
    async with client:
        await client.http.static_login(os.environ['BOT_TOKEN'])
        ws = await DiscordWebSocket.from_client(client, initial=True, shard_id=0)
        try:
            while ws.session_id is None:
                await ws.poll_event()
            session, sequence = ws.session_id, ws.sequence
            assert session is not None and sequence is not None
            await ws.send_as_json({'op': 1, 'd': sequence})
            while ws._keep_alive is not None and ws._keep_alive.latency == float('inf'):
                await ws.poll_event()
        finally:
            await ws.close()
        resumed = await DiscordWebSocket.from_client(
            client, initial=True, shard_id=0, session=session, sequence=sequence, resume=True
        )
        try:
            await resumed.poll_event()
            assert resumed.session_id == session
        finally:
            await resumed.close()


async def run() -> None:
    await main()
    async with asyncio.timeout(25):
        await gateway()


asyncio.run(run())
