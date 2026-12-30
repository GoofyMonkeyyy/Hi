cmake_minimum_required(VERSION 3.16)
project(imgui_stats LANGUAGES CXX)

if(NOT DEFINED IMGUI_DIR)
    message(FATAL_ERROR "Set IMGUI_DIR to a Dear ImGui source directory (the folder containing imgui.cpp and imgui.h).")
endif()

add_library(imgui_stats SHARED
    imgui_stats.cpp
    "${IMGUI_DIR}/imgui.cpp"
    "${IMGUI_DIR}/imgui_draw.cpp"
    "${IMGUI_DIR}/imgui_tables.cpp"
    "${IMGUI_DIR}/imgui_widgets.cpp"
)
target_include_directories(imgui_stats PRIVATE "${IMGUI_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}")
target_compile_features(imgui_stats PRIVATE cxx_std_17)
set_target_properties(imgui_stats PROPERTIES
    OUTPUT_NAME imgui_stats
)
