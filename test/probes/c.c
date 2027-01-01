#include <veiled/veiled.h>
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
    return 0;
}
