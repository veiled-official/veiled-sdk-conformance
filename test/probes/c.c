#include <veiled/veiled.h>
#include <veiled/gateway.h>
#include <zlib.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int id_of(const char *body, char *id, size_t size) {
    const char *start = strstr(body, "\"id\":\"");
    if (!start) return 0;
    start += 6;
    const char *end = strchr(start, '"');
    if (!end || (size_t)(end - start) >= size) return 0;
    memcpy(id, start, (size_t)(end - start));
    id[end - start] = '\0';
    return 1;
}

int main(void) {
    char base[512], id[64];
    snprintf(base, sizeof(base), "%s/api/v10", getenv("SERVER_URL"));
    veiled_client_config_t config = {0};
    config.token = getenv("BOT_TOKEN");
    config.base_url = base;
    config.max_retries = 5;
    if (veiled_global_init() != VEILED_OK) return 1;
    veiled_client_t *api = veiled_client_create(&config);
    if (!api) return 2;
    veiled_response_t response = {0};
    if (veiled_get_current_user(api, &response) != VEILED_OK || !id_of(response.body, id, sizeof(id)) || strcmp(id, "100001")) return 3;
    veiled_response_free(&response);
    if (veiled_get_guild(api, "200001", &response) != VEILED_OK || !id_of(response.body, id, sizeof(id)) || strcmp(id, "200001")) return 20;
    veiled_response_free(&response);
    if (veiled_get_channel(api, "400001", &response) != VEILED_OK || !id_of(response.body, id, sizeof(id)) || strcmp(id, "400001")) return 21;
    veiled_response_free(&response);
    if (veiled_create_message(api, "400001", "{\"content\":\"contract\"}", &response) != VEILED_OK || !id_of(response.body, id, sizeof(id))) return 4;
    veiled_response_free(&response);
    if (veiled_edit_message(api, "400001", id, "{\"content\":\"edited\"}", &response) != VEILED_OK || !strstr(response.body, "edited")) return 5;
    veiled_response_free(&response);
    if (veiled_delete_message(api, "400001", id, NULL, &response) != VEILED_OK || response.status_code != 204) return 6;
    veiled_response_free(&response);
    if (veiled_rest_request(api, "GET", "/test/ratelimit", NULL, NULL, &response) != VEILED_OK || !strstr(response.body, "true")) return 7;
    veiled_response_free(&response);
    veiled_client_destroy(api);
    config.token = "bad-token";
    api = veiled_client_create(&config);
    if (veiled_get_current_user(api, &response) != VEILED_ERR_HTTP || response.status_code != 401) return 8;
    veiled_response_free(&response);
    veiled_client_destroy(api);
    veiled_global_cleanup();
    char *identify = veiled_gateway_build_identify("contract-token", 1, "linux", "probe", "probe");
    char *heartbeat = veiled_gateway_build_heartbeat(42);
    char *resume = veiled_gateway_build_resume("contract-token", "session", 42);
    if (!identify || strcmp(identify, "{\"op\":2,\"d\":{\"token\":\"contract-token\",\"intents\":1,\"properties\":{\"os\":\"linux\",\"browser\":\"probe\",\"device\":\"probe\"}}}") || !heartbeat ||
        strcmp(heartbeat, "{\"op\":1,\"d\":42}") || !resume ||
        strcmp(resume, "{\"op\":6,\"d\":{\"token\":\"contract-token\",\"session_id\":\"session\",\"seq\":42}}")) return 9;
    veiled_free(identify);
    veiled_free(heartbeat);
    veiled_free(resume);
    const char *hello = "{\"op\":10,\"d\":{\"heartbeat_interval\":45000}}";
    unsigned char compressed[256];
    z_stream stream = {0};
    if (deflateInit(&stream, Z_DEFAULT_COMPRESSION) != Z_OK) return 10;
    stream.next_in = (Bytef *)hello;
    stream.avail_in = (uInt)strlen(hello);
    stream.next_out = compressed;
    stream.avail_out = sizeof(compressed);
    int result = deflate(&stream, Z_SYNC_FLUSH);
    size_t length = sizeof(compressed) - stream.avail_out;
    deflateEnd(&stream);
    if (result != Z_OK) return 11;
    veiled_zlib_inflater_t *inflater = veiled_zlib_inflater_create();
    char *decoded = NULL;
    size_t decoded_len = 0;
    if (!inflater || veiled_zlib_inflater_push(inflater, compressed, length, &decoded, &decoded_len) != VEILED_OK ||
        !decoded || decoded_len != strlen(hello) || memcmp(decoded, hello, decoded_len)) return 12;
    veiled_free(decoded);
    veiled_zlib_inflater_destroy(inflater);
    return 0;
}
