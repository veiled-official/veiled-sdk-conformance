<?php
declare(strict_types=1);

require getenv('SDK_DIR') . '/src/RestException.php';
require getenv('SDK_DIR') . '/src/RestClient.php';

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
