api = Veiled.REST.new(System.fetch_env!("BOT_TOKEN"), base_url: System.fetch_env!("SERVER_URL") <> "/api/v10")
{:ok, %{"id" => "100001"}} = Veiled.REST.get_current_user(api)
{:ok, %{"id" => "200001"}} = Veiled.REST.get_guild(api, "200001")
{:ok, %{"id" => "400001"}} = Veiled.REST.get_channel(api, "400001")
{:ok, %{"id" => id}} = Veiled.REST.create_message(api, "400001", %{"content" => "contract"})
{:ok, %{"content" => "edited"}} = Veiled.REST.edit_message(api, "400001", id, %{"content" => "edited"})
{:ok, _} = Veiled.REST.delete_message(api, "400001", id)
{:ok, %{"ok" => true}} = Veiled.REST.request(api, :get, "/test/ratelimit")
bad = Veiled.REST.new("bad-token", base_url: System.fetch_env!("SERVER_URL") <> "/api/v10")
{:error, %Veiled.REST.Error{status: 401}} = Veiled.REST.get_current_user(bad)

parent = self()
token = System.fetch_env!("BOT_TOKEN")
options = [
  token: token,
  intents: Veiled.Intents.guilds(),
  url: System.fetch_env!("GATEWAY_URL"),
  encoding: :json,
  compress: :zlib_stream,
  on_dispatch: fn event, data -> send(parent, {:dispatch, event, data}) end
]
{:ok, gateway} = Veiled.Gateway.start_link(options)
{session, sequence} = try do
  receive do
    {:dispatch, "READY", %{"session_id" => session}} ->
      :ok = GenServer.call(gateway, {:send_payload, Veiled.Gateway.build_heartbeat(Veiled.Gateway.state(gateway).seq)})
      deadline = System.monotonic_time(:millisecond) + 10_000
      wait_ack = fn recur ->
        if Veiled.Gateway.state(gateway).heartbeat_acks > 0 do
          :ok
        else
          if System.monotonic_time(:millisecond) > deadline, do: raise("heartbeat ACK timeout")
          Process.sleep(10)
          recur.(recur)
        end
      end
      :ok = wait_ack.(wait_ack)
      {session, Veiled.Gateway.state(gateway).seq}
  after
    10_000 -> raise "READY timeout"
  end
after
  Veiled.Gateway.close_for_resume(gateway)
end
{:ok, resumed_gateway} = Veiled.Gateway.start_link(Keyword.merge(options, session_id: session, seq: sequence))
try do
  receive do
    {:dispatch, "RESUMED", _} -> :ok
  after
    10_000 -> raise "RESUMED timeout"
  end
after
  Veiled.Gateway.close(resumed_gateway)
end