import java.util.Map;
import lol.veiled.sdk.VeiledApiException;
import lol.veiled.sdk.VeiledRestClient;

class JavaProbe {
    public static void main(String[] args) {
        String base = System.getenv("SERVER_URL") + "/api/v10";
        try (var api = new VeiledRestClient(System.getenv("BOT_TOKEN"), base)) {
            if (!"100001".equals(api.getCurrentUser().get("id"))) throw new AssertionError("get me");
            var message = api.createMessage("400001", "contract");
            String id = (String) message.get("id");
            if (!"edited".equals(api.editMessage("400001", id, Map.of("content", "edited")).get("content")))
                throw new AssertionError("edit message");
            api.deleteMessage("400001", id);
            if (!Boolean.TRUE.equals(api.requestObject("GET", "/test/ratelimit", null, null).get("ok")))
                throw new AssertionError("rate limit retry");
        }
        try (var bad = new VeiledRestClient("bad-token", base)) {
            bad.getCurrentUser();
            throw new AssertionError("unauthorized request succeeded");
        } catch (VeiledApiException error) {
            if (error.getStatusCode() != 401) throw error;
        }
    }
}
