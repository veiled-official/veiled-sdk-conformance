require File.join(ENV.fetch('SDK_DIR'), 'lib/veiled')

api = Veiled::RestClient.new(ENV.fetch('BOT_TOKEN'), api_base: ENV.fetch('SERVER_URL') + '/api/v10')
raise 'get me' unless api.get_current_user.fetch('id') == '100001'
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

gateway = Veiled::GatewayClient.new(
  token: ENV.fetch('BOT_TOKEN'),
  intents: Veiled::GatewayClient::Intents::GUILDS,
  gateway_url: ENV.fetch('GATEWAY_URL')
)
begin
  gateway.connect!
  deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 10
  ready = ack = resumed = false
  until resumed
    raise 'gateway timeout' if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
    payload = gateway.step
    raise 'gateway closed' unless payload
    if payload['t'] == 'READY'
      raise 'missing session' unless gateway.session_id
      ready = true
      gateway.send_heartbeat
    elsif payload['op'] == Veiled::GatewayClient::Opcodes::HEARTBEAT_ACK
      ack = gateway.last_heartbeat_ack
      gateway.send_resume
    elsif payload['t'] == 'RESUMED'
      resumed = true
    end
  end
  raise 'gateway contract incomplete' unless ready && ack && resumed
ensure
  gateway.close
end
