package main

import (
    "context"
    "encoding/json"
    "fmt"
    "os"
    "time"

    veiled "github.com/veiled-official/veiled.go"
)

func main() {
    if err := run(); err != nil {
        fmt.Fprintln(os.Stderr, err)
        os.Exit(1)
    }
}

func run() error {
    ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
    defer cancel()
    client := veiled.NewClient(os.Getenv("BOT_TOKEN"), veiled.WithAPIBase(os.Getenv("SERVER_URL")+"/api/v10"))
    me, err := client.GetCurrentUser(ctx)
    if err != nil || me.ID != "100001" { return fmt.Errorf("get me: %v", err) }
    guild, err := client.GetGuild(ctx, "200001")
    if err != nil || guild.ID != "200001" { return fmt.Errorf("get guild: %v", err) }
    channel, err := client.GetChannel(ctx, "400001")
    if err != nil || channel.ID != "400001" { return fmt.Errorf("get channel: %v", err) }
    msg, err := client.CreateMessage(ctx, "400001", veiled.MessageCreateParams{Content: "contract"})
    if err != nil { return err }
    content := "edited"
    edited, err := client.EditMessage(ctx, "400001", msg.ID, veiled.MessageEditParams{Content: &content})
    if err != nil || edited.Content != content { return fmt.Errorf("edit message: %v", err) }
    if err := client.DeleteMessage(ctx, "400001", msg.ID); err != nil { return err }
    _, _, err = client.DoRaw(ctx, "GET", "/test/ratelimit", nil)
    if err != nil { return fmt.Errorf("rate limit retry: %w", err) }
    bad := veiled.NewClient("bad-token", veiled.WithAPIBase(os.Getenv("SERVER_URL")+"/api/v10"))
    if _, err := bad.GetCurrentUser(ctx); err == nil { return fmt.Errorf("unauthorized request succeeded") }

    events := make(chan string, 8)
    errs := make(chan error, 8)
    gateway := veiled.NewGatewayClient(veiled.GatewayConfig{
        Token: os.Getenv("BOT_TOKEN"), GatewayURL: os.Getenv("GATEWAY_URL"), Intents: veiled.IntentGuilds,
        OnDispatch: func(name string, data json.RawMessage) { events <- name },
        OnError: func(err error) { errs <- err },
    })
    if err := gateway.Connect(ctx); err != nil { return err }
    defer gateway.Close()
    wait := func(want string) error {
        select {
        case name := <-events:
            if name != want { return fmt.Errorf("expected %s, got %s", want, name) }
            return nil
        case err := <-errs: return err
        case <-ctx.Done(): return ctx.Err()
        }
    }
    if err := wait("READY"); err != nil { return err }
    if err := gateway.SendHeartbeat(); err != nil { return err }
    for gateway.HeartbeatAcks() == 0 {
        select {
        case err := <-errs: return err
        case <-ctx.Done(): return ctx.Err()
        case <-time.After(5*time.Millisecond):
        }
    }
    session := gateway.SessionID()
    sequence := gateway.Sequence()
    gateway.Close()
    resumed := veiled.NewGatewayClient(veiled.GatewayConfig{
        Token: os.Getenv("BOT_TOKEN"), GatewayURL: os.Getenv("GATEWAY_URL"), Intents: veiled.IntentGuilds,
        OnDispatch: func(name string, data json.RawMessage) { events <- name },
        OnError: func(err error) { errs <- err },
    })
    resumed.SetSessionState(session, sequence)
    if err := resumed.Connect(ctx); err != nil { return err }
    defer resumed.Close()
    return wait("RESUMED")
}
