#pragma once

#include "driver/gpio.h"

#define RGB_RED_PIN    GPIO_NUM_10
#define RGB_GREEN_PIN  GPIO_NUM_11
#define RGB_BLUE_PIN   GPIO_NUM_12

enum class VoiceUiState {
    IDLE,
    WAKEWORD_DETECTED,  // Kuning: R=1, G=1, B=0
    WAITING_COMMAND,    // Putih:  R=1, G=1, B=1
    RESPONDING          // Hijau:  R=0, G=1, B=0
};

static inline void rgb_led_init(void) {
    gpio_config_t io_conf = {};
    io_conf.intr_type = GPIO_INTR_DISABLE;
    io_conf.mode = GPIO_MODE_OUTPUT;
    io_conf.pin_bit_mask = (1ULL << RGB_RED_PIN) |
                           (1ULL << RGB_GREEN_PIN) |
                           (1ULL << RGB_BLUE_PIN);
    io_conf.pull_down_en = GPIO_PULLDOWN_DISABLE;
    io_conf.pull_up_en = GPIO_PULLUP_DISABLE;
    gpio_config(&io_conf);

    gpio_set_level(RGB_RED_PIN, 0);
    gpio_set_level(RGB_GREEN_PIN, 0);
    gpio_set_level(RGB_BLUE_PIN, 0);
}

static inline void rgb_led_set(int r, int g, int b) {
    gpio_set_level(RGB_RED_PIN, r ? 1 : 0);
    gpio_set_level(RGB_GREEN_PIN, g ? 1 : 0);
    gpio_set_level(RGB_BLUE_PIN, b ? 1 : 0);
}

static inline void rgb_led_set_state(VoiceUiState state) {
    switch (state) {
        case VoiceUiState::WAKEWORD_DETECTED:
            // KUNING
            rgb_led_set(1, 1, 0);
            break;
        case VoiceUiState::WAITING_COMMAND:
            // PUTIH
            rgb_led_set(1, 1, 1);
            break;
        case VoiceUiState::RESPONDING:
            // HIJAU
            rgb_led_set(0, 1, 0);
            break;
        case VoiceUiState::IDLE:
        default:
            // MATI
            rgb_led_set(0, 0, 0);
            break;
    }
}
