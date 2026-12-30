#pragma once

#ifdef __cplusplus
extern "C" {
#endif

// Set a latency sample supplied by the application (for example, a game server
// heartbeat). Use a negative value to display "--".
void imgui_stats_set_ping_ms(float ping_ms);

// Enable or hide the panel. The panel starts enabled.
void imgui_stats_set_visible(int visible);

// Call once per frame after ImGui::NewFrame(). Requires the host to own and
// initialize the Dear ImGui context and renderer/platform backends.
void imgui_stats_render(void);

#ifdef __cplusplus
}
#endif
