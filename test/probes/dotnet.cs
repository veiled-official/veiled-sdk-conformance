using System.Net;
using System.Text.Json;
using Veiled.Net;
using Veiled.Net.DiscordCompat;

using var compat = VeiledDiscordCompat.CreateHandler();
if (compat.RewriteUri(new Uri("https://discord.com/api/v10/users/@me")).AbsoluteUri !=
    "https://api.veiled.lol/api/v10/users/@me") throw new Exception("compat URL");

var baseUrl = Environment.GetEnvironmentVariable("SERVER_URL") + "/api/v10";
using var api = new VeiledRestClient(Environment.GetEnvironmentVariable("BOT_TOKEN")!, baseUrl);
using var me = await api.GetCurrentUserAsync();
if (me.RootElement.GetProperty("id").GetString() != "100001") throw new Exception("get me");
using var guild = await api.GetGuildAsync("200001");
using var channel = await api.GetChannelAsync("400001");
if (guild.RootElement.GetProperty("id").GetString() != "200001" ||
    channel.RootElement.GetProperty("id").GetString() != "400001") throw new Exception("guild or channel");
using var message = await api.CreateMessageAsync("400001", new { content = "contract" });
var id = message.RootElement.GetProperty("id").GetString()!;
using var edited = await api.EditMessageAsync("400001", id, new { content = "edited" });
if (edited.RootElement.GetProperty("content").GetString() != "edited") throw new Exception("edit message");
await api.DeleteMessageAsync("400001", id);
using var retry = await api.SendJsonAsync(HttpMethod.Get, "/test/ratelimit");
if (retry!.RootElement.GetProperty("ok").GetBoolean() != true) throw new Exception("rate limit retry");
using var bad = new VeiledRestClient("bad-token", baseUrl);
try {
    await bad.GetCurrentUserAsync();
    throw new Exception("unauthorized request succeeded");
} catch (VeiledApiException error) when (error.ApiStatusCode == HttpStatusCode.Unauthorized) {}

var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var ack = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var resumed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
await using var gateway = new VeiledGatewayClient(
    Environment.GetEnvironmentVariable("BOT_TOKEN")!, intents: 1,
    gatewayUrl: Environment.GetEnvironmentVariable("GATEWAY_URL")!);
gateway.OnDispatch += (name, _) => {
    if (name == "READY") ready.TrySetResult();
    if (name == "RESUMED") resumed.TrySetResult();
    return Task.CompletedTask;
};
gateway.OnHeartbeatAck += () => {
    ack.TrySetResult();
    return Task.CompletedTask;
};
using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
await gateway.ConnectAsync(timeout.Token);
await ready.Task.WaitAsync(timeout.Token);
await gateway.SendHeartbeatAsync(timeout.Token);
await ack.Task.WaitAsync(timeout.Token);
if (gateway.SessionId is null || gateway.LastSequence is null) throw new Exception("missing gateway session");
await using var reconnect = new VeiledGatewayClient(
    Environment.GetEnvironmentVariable("BOT_TOKEN")!, intents: 1,
    gatewayUrl: Environment.GetEnvironmentVariable("GATEWAY_URL")!, autoIdentify: false);
var hello = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
reconnect.OnHello += _ => { hello.TrySetResult(); return Task.CompletedTask; };
reconnect.OnResumed += _ => { resumed.TrySetResult(); return Task.CompletedTask; };
await reconnect.ConnectAsync(timeout.Token);
await hello.Task.WaitAsync(timeout.Token);
await reconnect.ResumeAsync(gateway.SessionId, gateway.LastSequence.Value, timeout.Token);
await resumed.Task.WaitAsync(timeout.Token);