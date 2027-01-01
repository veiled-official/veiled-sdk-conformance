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
    auto id = id_of(api.create_message("400001", R"({"content":"contract"})").body);
    if (api.edit_message("400001", id, R"({"content":"edited"})").body.find("edited") == std::string::npos) return 2;
    if (api.delete_message("400001", id).status != 204) return 3;
    if (!api.request("GET", "/test/ratelimit").ok()) return 4;
    veiled::RestClient bad("bad-token", base);
    if (bad.get_current_user().status != 401) return 5;
}
