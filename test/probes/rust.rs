use reqwest::Method;
use serde_json::{json, Value};
use veiled_rs::{opcode, VeiledConfig, VeiledError, VeiledGatewayClient, VeiledRestClient};

#[tokio::main]
async fn main() {
    let base = format!("{}/api/v10", std::env::var("SERVER_URL").unwrap());
    let api = VeiledRestClient::from_config(VeiledConfig::new(std::env::var("BOT_TOKEN").unwrap()).with_api_base(&base));
    assert_eq!(api.get_current_user().await.unwrap().id, "100001");
    assert_eq!(api.get_guild("200001").await.unwrap().id, "200001");
    assert_eq!(api.get_channel("400001").await.unwrap().id, "400001");
    let message = api.create_message("400001", &json!({"content":"contract"})).await.unwrap();
    let edited = api.edit_message("400001", &message.id, &json!({"content":"edited"})).await.unwrap();
    assert_eq!(edited.content, "edited");
    api.delete_message("400001", &message.id, None).await.unwrap();
    let result: Value = api.request_json::<Value, Value>(Method::GET, "/test/ratelimit", None, None).await.unwrap();
    assert_eq!(result["ok"], true);
    let bad = VeiledRestClient::from_config(VeiledConfig::new("bad-token").with_api_base(base));
    assert!(matches!(bad.get_current_user().await, Err(VeiledError::Api { status: 401, .. })));
    let mut gateway = VeiledGatewayClient::connect(
        &std::env::var("GATEWAY_URL").unwrap(),
        std::env::var("BOT_TOKEN").unwrap(),
        1,
    ).await.unwrap();
    assert_eq!(gateway.next_payload().await.unwrap().unwrap().op, opcode::HELLO);
    gateway.identify().await.unwrap();
    let ready = gateway.next_payload().await.unwrap().unwrap();
    assert_eq!(ready.t.as_deref(), Some("READY"));
    let session = gateway.session_id().unwrap().to_owned();
    let sequence = gateway.last_sequence().unwrap();
    gateway.send_heartbeat().await.unwrap();
    assert_eq!(gateway.next_payload().await.unwrap().unwrap().op, opcode::HEARTBEAT_ACK);
    gateway.close().await.unwrap();
    let mut gateway = VeiledGatewayClient::connect(
        &std::env::var("GATEWAY_URL").unwrap(),
        std::env::var("BOT_TOKEN").unwrap(),
        1,
    ).await.unwrap();
    assert_eq!(gateway.next_payload().await.unwrap().unwrap().op, opcode::HELLO);
    gateway.resume(&session, sequence).await.unwrap();
    assert_eq!(gateway.next_payload().await.unwrap().unwrap().t.as_deref(), Some("RESUMED"));
    gateway.close().await.unwrap();
}
