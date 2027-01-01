using System.Net;
using System.Text.Json;
using Veiled.Net;

var baseUrl = Environment.GetEnvironmentVariable("SERVER_URL") + "/api/v10";
using var api = new VeiledRestClient(Environment.GetEnvironmentVariable("BOT_TOKEN")!, baseUrl);
using var me = await api.GetCurrentUserAsync();
if (me.RootElement.GetProperty("id").GetString() != "100001") throw new Exception("get me");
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
