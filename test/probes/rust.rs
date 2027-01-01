use reqwest::Method;
use serde_json::{json, Value};
use veiled_rs::{VeiledConfig, VeiledError, VeiledRestClient};

#[tokio::main]
async fn main() {
    let base = format!("{}/api/v10", std::env::var("SERVER_URL").unwrap());
    let api = VeiledRestClient::from_config(VeiledConfig::new(std::env::var("BOT_TOKEN").unwrap()).with_api_base(&base));
    assert_eq!(api.get_current_user().await.unwrap().id, "100001");
    let message = api.create_message("400001", &json!({"content":"contract"})).await.unwrap();
    let edited = api.edit_message("400001", &message.id, &json!({"content":"edited"})).await.unwrap();
    assert_eq!(edited.content, "edited");
    api.delete_message("400001", &message.id, None).await.unwrap();
    let result: Value = api.request_json::<Value, Value>(Method::GET, "/test/ratelimit", None, None).await.unwrap();
    assert_eq!(result["ok"], true);
    let bad = VeiledRestClient::from_config(VeiledConfig::new("bad-token").with_api_base(base));
    assert!(matches!(bad.get_current_user().await, Err(VeiledError::Api { status: 401, .. })));
}
