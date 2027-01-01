<?php
declare(strict_types=1);

if (getenv('SDK_PACKAGED') === '1') {
    require getenv('SDK_PACKAGE_DIR') . '/vendor/autoload.php';
} else {
    require getenv('SDK_DIR') . '/src/RestException.php';
    require getenv('SDK_DIR') . '/src/RestClient.php';
    require getenv('SDK_DIR') . '/src/GatewayClient.php';
}

$api = new Veiled\RestClient(getenv('BOT_TOKEN'), getenv('SERVER_URL') . '/api/v10');
if ($api->getCurrentUser()['id'] !== '100001') throw new RuntimeException('get me');
if ($api->getGuild('200001')['id'] !== '200001' ||
    $api->getChannel('400001')['id'] !== '400001') throw new RuntimeException('guild or channel');
$message = $api->createMessage('400001', ['content' => 'contract']);
$edited = $api->editMessage('400001', $message['id'], ['content' => 'edited']);
if ($edited['content'] !== 'edited') throw new RuntimeException('edit message');
$api->deleteMessage('400001', $message['id']);
if ($api->request('GET', '/test/ratelimit')['ok'] !== true) throw new RuntimeException('rate limit retry');
try {
    (new Veiled\RestClient('bad-token', getenv('SERVER_URL') . '/api/v10'))->getCurrentUser();
    throw new RuntimeException('unauthorized request succeeded');
} catch (Veiled\RestException $error) {
    if ($error->statusCode !== 401) throw $error;
}
$token = getenv('BOT_TOKEN');
$url = getenv('GATEWAY_URL');
$gateway = new Veiled\GatewayClient($token, Veiled\GatewayClient::INTENT_GUILDS, $url);
$session = null;
$sequence = null;
$gateway->onDispatch(function (string $event, array $data) use ($gateway, &$session, &$sequence): void {
    if ($event === 'READY') {
        $session = $data['session_id'] ?? null;
        $gateway->sendHeartbeat();
        $gateway->requestGuildMembers('200001');
    } elseif ($event === 'GUILD_MEMBERS_CHUNK') {
        if (!(new ReflectionProperty($gateway, 'heartbeatAcked'))->getValue($gateway)) {
            throw new RuntimeException('Heartbeat ACK not processed');
        }
        $sequence = (new ReflectionProperty($gateway, 'sequence'))->getValue($gateway);
        $gateway->closeForResume();
    }
});
try { $gateway->run(); } finally { $gateway->closeForResume(); }
if (!$session || $sequence === null) throw new RuntimeException('Gateway session missing');
$resumed = false;
$next = new Veiled\GatewayClient($token, Veiled\GatewayClient::INTENT_GUILDS, $url);
$next->restoreSession($session, $sequence);
$next->onDispatch(function (string $event) use ($next, &$resumed): void {
    if ($event === 'RESUMED') {
        $resumed = true;
        $next->stop();
    }
});
try { $next->run(); } finally { $next->stop(); }
if (!$resumed) throw new RuntimeException('Gateway did not resume');