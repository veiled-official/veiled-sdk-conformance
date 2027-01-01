require ENV['SDK_PACKAGED'] == '1' ? 'veiled' : File.join(ENV.fetch('SDK_DIR'), 'lib/veiled')

api = Veiled::RestClient.new(ENV.fetch('BOT_TOKEN'), api_base: ENV.fetch('SERVER_URL') + '/api/v10')
raise 'get me' unless api.get_current_user.fetch('id') == '100001'
raise 'guild or channel' unless api.get_guild('200001')['id'] == '200001' && api.get_channel('400001')['id'] == '400001'
message = api.create_message('400001', { content: 'contract' })
edited = api.edit_message('400001', message.fetch('id'), { content: 'edited' })
raise 'edit message' unless edited.fetch('content') == 'edited'
api.delete_message('400001', message.fetch('id'))
raise 'rate limit retry' unless api.request(:get, '/test/ratelimit').fetch('ok')
begin
  Veiled::RestClient.new('bad-token', api_base: ENV.fetch('SERVER_URL') + '/api/v10').get_current_user
  raise 'unauthorized request succeeded'
rescue Veiled::APIError => error
  raise unless error.status == 401
end

token = ENV.fetch('BOT_TOKEN')
url = ENV.fetch('GATEWAY_URL')
gateway = Veiled::GatewayClient.new(token: token, intents: Veiled::GatewayClient::Intents::GUILDS, gateway_url: url)
begin
  gateway.connect!
  deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 10
  ack = false
  until ack
    raise 'gateway timeout' if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
    payload = gateway.step
    raise 'gateway closed' unless payload
    gateway.send_heartbeat if payload['t'] == 'READY'
    ack = gateway.last_heartbeat_ack if payload['op'] == Veiled::GatewayClient::Opcodes::HEARTBEAT_ACK
  end
  session, sequence = gateway.session_id, gateway.seq
ensure
  gateway.close(4000, "resume")
end
next_gateway = Veiled::GatewayClient.new(token: token, intents: Veiled::GatewayClient::Intents::GUILDS, gateway_url: url)
next_gateway.restore_session(session_id: session, sequence: sequence)
begin
  next_gateway.connect!
  resumed = false
  deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 10
  until resumed
    raise 'resume timeout' if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
    payload = next_gateway.step
    raise 'resume connection closed' unless payload
    resumed = payload['t'] == 'RESUMED'
  end
ensure
  next_gateway.close
end