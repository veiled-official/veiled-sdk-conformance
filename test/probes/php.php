<?php
declare(strict_types=1);

require getenv('SDK_DIR') . '/src/RestException.php';
require getenv('SDK_DIR') . '/src/RestClient.php';
require getenv('SDK_DIR') . '/src/GatewayClient.php';

$api = new Veiled\RestClient(getenv('BOT_TOKEN'), getenv('SERVER_URL') . '/api/v10');
if ($api->getCurrentUser()['id'] !== '100001') throw new RuntimeException('get me');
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
$gateway = new Veiled\GatewayClient(getenv('BOT_TOKEN'), Veiled\GatewayClient::INTENT_GUILDS, getenv('GATEWAY_URL'));
$ready = false;
$resumed = false;
$gateway->onDispatch(function (string $event, array $data) use ($gateway, &$ready, &$resumed): void {
    if ($event === 'READY') {
        if (empty($data['session_id'])) throw new RuntimeException('Missing session ID');
        $ready = true;
        $gateway->sendHeartbeat();
        $gateway->sendResume();
    } elseif ($event === 'RESUMED') {
        $ack = (new ReflectionProperty($gateway, 'heartbeatAcked'))->getValue($gateway);
        if (!$ack) throw new RuntimeException('Heartbeat ACK not processed');
        $resumed = true;
        $gateway->stop();
    }
});
try {
    $gateway->run();
} finally {
    $gateway->stop();
}
if (!$ready || !$resumed) throw new RuntimeException('Gateway did not resume');
