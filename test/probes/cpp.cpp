#include <veiled/gateway.hpp>
#include <cstring>
#include <zlib.h>
#include <veiled/rest.hpp>
#include <cstdlib>
#include <stdexcept>
#include <string>

static std::string id_of(const std::string& body) {
    auto pos = body.find("\"id\":\"");
    if (pos == std::string::npos) throw std::runtime_error("missing id");
    pos += 6;
    return body.substr(pos, body.find('"', pos) - pos);
}

int main() {
    std::string base = std::string(std::getenv("SERVER_URL")) + "/api/v10";
    veiled::RestClient api(std::getenv("BOT_TOKEN"), base);
    if (id_of(api.get_current_user().body) != "100001") return 1;
    if (id_of(api.get_guild("200001").body) != "200001" ||
        id_of(api.get_channel("400001").body) != "400001") return 20;
    auto id = id_of(api.create_message("400001", R"({"content":"contract"})").body);
    if (api.edit_message("400001", id, R"({"content":"edited"})").body.find("edited") == std::string::npos) return 2;
    if (api.delete_message("400001", id).status != 204) return 3;
    if (!api.request("GET", "/test/ratelimit").ok()) return 4;
    veiled::RestClient bad("bad-token", base);
    if (bad.get_current_user().status != 401) return 5;
    veiled::GatewayClient gateway("contract-token", 1);
    const auto hello = std::string(R"({"op":10,"d":{"heartbeat_interval":45000}})");
    z_stream stream{};
    if (deflateInit(&stream, Z_DEFAULT_COMPRESSION) != Z_OK) return 6;
    unsigned char compressed[256]{};
    stream.next_in = reinterpret_cast<Bytef*>(const_cast<char*>(hello.data()));
    stream.avail_in = static_cast<uInt>(hello.size());
    stream.next_out = compressed;
    stream.avail_out = sizeof(compressed);
    const int result = deflate(&stream, Z_SYNC_FLUSH);
    const auto length = sizeof(compressed) - stream.avail_out;
    deflateEnd(&stream);
    if (result != Z_OK) return 7;
    auto frame = gateway.process_binary_frame(std::span<const uint8_t>(compressed, length));
    if (!frame || frame->op != 10 || gateway.heartbeat_interval_ms() != 45000) return 8;
    if (gateway.identify_payload().find(R"("op":2)") == std::string::npos) return 9;
    auto ready = gateway.process_text_frame(R"({"op":0,"s":42,"t":"READY","d":{"session_id":"session","resume_gateway_url":"ws://localhost"}})");
    if (ready.op != 0 || gateway.session_id() != "session" || gateway.last_sequence() != 42) return 10;
    if (gateway.heartbeat_payload() != R"({"op":1,"d":42})") return 11;
    if (gateway.process_text_frame(R"({"op":11,"d":null})").op != 11 || !gateway.heartbeat_acked()) return 12;
    if (gateway.resume_payload() != R"({"op":6,"d":{"token":"contract-token","session_id":"session","seq":42}})") return 13;
}
