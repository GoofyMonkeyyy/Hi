#include "imgui_stats.h"

#include <imgui.h>

#include <atomic>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

namespace {
std::atomic<float> g_ping_ms{-1.0f};
std::atomic<bool> g_visible{true};

struct CpuTimes {
    unsigned long long idle = 0;
    unsigned long long total = 0;
};

bool read_cpu_times(CpuTimes& out) {
    std::ifstream file("/proc/stat");
    std::string label;
    unsigned long long user = 0, nice = 0, system = 0, idle = 0;
    unsigned long long iowait = 0, irq = 0, softirq = 0, steal = 0;
    if (!(file >> label >> user >> nice >> system >> idle >> iowait >> irq >> softirq >> steal) || label != "cpu")
        return false;
    out.idle = idle + iowait;
    out.total = user + nice + system + idle + iowait + irq + softirq + steal;
    return true;
}

float cpu_percent() {
    static CpuTimes previous{};
    static bool have_previous = false;
    CpuTimes current;
    if (!read_cpu_times(current)) return -1.0f;
    if (!have_previous) {
        previous = current;
        have_previous = true;
        return -1.0f;
    }
    const auto total_delta = current.total - previous.total;
    const auto idle_delta = current.idle - previous.idle;
    previous = current;
    if (total_delta == 0) return 0.0f;
    return 100.0f * static_cast<float>(total_delta - idle_delta) / static_cast<float>(total_delta);
}

bool memory_usage_mb(float& used, float& total) {
    std::ifstream file("/proc/meminfo");
    std::string key, unit;
    unsigned long long value = 0, mem_total = 0, mem_available = 0;
    while (file >> key >> value >> unit) {
        if (key == "MemTotal:") mem_total = value;
        else if (key == "MemAvailable:") mem_available = value;
        if (mem_total && mem_available) break;
    }
    if (!mem_total || !mem_available) return false;
    total = static_cast<float>(mem_total) / 1024.0f;
    used = static_cast<float>(mem_total - mem_available) / 1024.0f;
    return true;
}
} // namespace

extern "C" void imgui_stats_set_ping_ms(float ping_ms) {
    g_ping_ms.store(ping_ms, std::memory_order_relaxed);
}

extern "C" void imgui_stats_set_visible(int visible) {
    g_visible.store(visible != 0, std::memory_order_relaxed);
}

extern "C" void imgui_stats_render(void) {
    if (!g_visible.load(std::memory_order_relaxed)) return;

    ImGui::SetNextWindowSize(ImVec2(230.0f, 0.0f), ImGuiCond_FirstUseEver);
    if (!ImGui::Begin("Performance", nullptr, ImGuiWindowFlags_AlwaysAutoResize)) {
        ImGui::End();
        return;
    }

    const float fps = ImGui::GetIO().Framerate;
    ImGui::Text("FPS"); ImGui::SameLine(90.0f); ImGui::Text("%.0f", fps);

    const float ping = g_ping_ms.load(std::memory_order_relaxed);
    ImGui::Text("Ping"); ImGui::SameLine(90.0f);
    if (ping >= 0.0f) ImGui::Text("%.0f ms", ping);
    else ImGui::TextUnformatted("--");

    const float cpu = cpu_percent();
    ImGui::Text("CPU"); ImGui::SameLine(90.0f);
    if (cpu >= 0.0f) ImGui::Text("%.1f%%", cpu);
    else ImGui::TextUnformatted("sampling...");

    float used_mb = 0.0f, total_mb = 0.0f;
    ImGui::Text("Memory"); ImGui::SameLine(90.0f);
    if (memory_usage_mb(used_mb, total_mb)) ImGui::Text("%.0f / %.0f MB", used_mb, total_mb);
    else ImGui::TextUnformatted("unavailable");

    ImGui::End();
}
