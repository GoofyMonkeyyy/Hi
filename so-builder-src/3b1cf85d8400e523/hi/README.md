# ImGui stats shared library

This library draws a compact Dear ImGui panel with FPS, ping, system CPU use,
and system memory use. FPS comes from the active ImGui context. CPU and memory
are read from Linux `/proc`; ping is supplied by the application.

## Build on Linux

Use a Dear ImGui source checkout (or source directory) and CMake:

```sh
cmake -S . -B build -DIMGUI_DIR=/path/to/imgui
cmake --build build --config Release
```

The output is `build/libimgui_stats.so`.

## Integrate

The host must initialize Dear ImGui and its platform/renderer backends first.
Load/link this library, then call `imgui_stats_render()` after
`ImGui::NewFrame()` and before `ImGui::Render()` on every frame. Pass the
application's current latency with `imgui_stats_set_ping_ms(value)`; pass a
negative number when no sample is available. Call `imgui_stats_set_visible(0)`
to hide the panel.

The C ABI is declared in `imgui_stats.h`. On Windows, this source can also be
built as a DLL by CMake, though the requested `.so` target is for Linux.
