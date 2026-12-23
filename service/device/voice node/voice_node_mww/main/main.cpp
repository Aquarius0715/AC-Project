#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cmath>
#include <algorithm>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/event_groups.h"
#include "esp_wifi.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "esp_heap_caps.h"
#include "nvs_flash.h"
#include "driver/i2s_std.h"
#include "driver/gpio.h"
#include "esp_websocket_client.h"

#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_resource_variable.h"
#include "tensorflow/lite/micro/system_setup.h"
#include "microfrontend.hpp"
#include "model_data.h"

static const char *TAG = "MWW_NODE";

// ===============================
// KONFIGURASI JARINGAN, PIN & MODEL
// ===============================
#define WIFI_SSID           "smartliving-huawei-2.4G/5G"
#define WIFI_PASS           "SmartLiving#123"
#define WS_SERVER_URI       "ws://10.100.1.17:5000/ws/audio"

#define I2S_WS_PIN          4
#define I2S_SCK_PIN         5
#define I2S_SD_PIN          6

#define RGB_RED_PIN         GPIO_NUM_10
#define RGB_GREEN_PIN       GPIO_NUM_11
#define RGB_BLUE_PIN        GPIO_NUM_12

#define MODEL_DATA_ARRAY    g_wakeword_model

// Ambang deteksi (turunkan ke 0.65f jika kurang sensitif)
#define PROB_CUTOFF         0.10f
#define SLIDING_WINDOW_SIZE 5

// Pengaturan VAD saat streaming perintah ke server
#define SPEECH_RMS_THRESH   350
#define SILENCE_TIMEOUT_MS  1500
#define MIN_RECORD_MS       1000
#define MAX_RECORD_MS       8000
#define SERVER_TIMEOUT_MS   15000

typedef enum {
    STATE_WAIT_WAKEWORD,
    STATE_STREAMING_CMD,
    STATE_WAIT_RESPONSE,
    STATE_RESET_STANDBY
} app_state_t;

typedef enum {
    LED_OFF,
    LED_YELLOW,
    LED_WHITE,
    LED_GREEN
} led_state_t;

static volatile app_state_t current_state = STATE_WAIT_WAKEWORD;
static EventGroupHandle_t wifi_event_group;
#define WIFI_CONNECTED_BIT BIT0

static i2s_chan_handle_t rx_chan;
static esp_websocket_client_handle_t ws_client = NULL;

// ===============================
// 0. KONTROL RGB LED
// ===============================
static void rgb_led_set(int r, int g, int b) {
    // Active-low: 0 = ON, 1 = OFF
    gpio_set_level(RGB_RED_PIN, r ? 0 : 1);
    gpio_set_level(RGB_GREEN_PIN, g ? 0 : 1);
    gpio_set_level(RGB_BLUE_PIN, b ? 0 : 1);
}

static void set_led_state(led_state_t state) {
    switch (state) {
        case LED_YELLOW:
            rgb_led_set(1, 1, 0);  // Kuning: wake word terdeteksi
            break;
        case LED_WHITE:
            rgb_led_set(1, 1, 1);  // Putih: menunggu / streaming perintah
            break;
        case LED_GREEN:
            rgb_led_set(0, 1, 0);  // Hijau: sedang merespons
            break;
        case LED_OFF:
        default:
            rgb_led_set(0, 0, 0);  // Mati / standby
            break;
    }
}

static void init_rgb_led(void) {
    gpio_config_t io_conf = {};
    io_conf.intr_type = GPIO_INTR_DISABLE;
    io_conf.mode = GPIO_MODE_OUTPUT;
    io_conf.pin_bit_mask = (1ULL << RGB_RED_PIN) |
                           (1ULL << RGB_GREEN_PIN) |
                           (1ULL << RGB_BLUE_PIN);
    io_conf.pull_down_en = GPIO_PULLDOWN_DISABLE;
    io_conf.pull_up_en = GPIO_PULLUP_DISABLE;
    ESP_ERROR_CHECK(gpio_config(&io_conf));
    set_led_state(LED_OFF);
}

// ===============================
// 1. INISIALISASI WI-FI
// ===============================
static void wifi_event_handler(void *arg, esp_event_base_t event_base, int32_t event_id, void *event_data) {
    if (event_base == WIFI_EVENT && event_id == WIFI_EVENT_STA_START) {
        esp_wifi_connect();
    } else if (event_base == WIFI_EVENT && event_id == WIFI_EVENT_STA_DISCONNECTED) {
        xEventGroupClearBits(wifi_event_group, WIFI_CONNECTED_BIT);
        esp_wifi_connect();
    } else if (event_base == IP_EVENT && event_id == IP_EVENT_STA_GOT_IP) {
        ip_event_got_ip_t *event = (ip_event_got_ip_t *)event_data;
        ESP_LOGI(TAG, "WiFi Connected! IP: " IPSTR, IP2STR(&event->ip_info.ip));
        xEventGroupSetBits(wifi_event_group, WIFI_CONNECTED_BIT);
    }
}

static void init_wifi(void) {
    wifi_event_group = xEventGroupCreate();
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_create_default_wifi_sta();

    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&cfg));
    ESP_ERROR_CHECK(esp_event_handler_instance_register(WIFI_EVENT, ESP_EVENT_ANY_ID, &wifi_event_handler, NULL, NULL));
    ESP_ERROR_CHECK(esp_event_handler_instance_register(IP_EVENT, IP_EVENT_STA_GOT_IP, &wifi_event_handler, NULL, NULL));

    wifi_config_t wifi_config = {};
    snprintf((char *)wifi_config.sta.ssid, sizeof(wifi_config.sta.ssid), "%s", WIFI_SSID);
    snprintf((char *)wifi_config.sta.password, sizeof(wifi_config.sta.password), "%s", WIFI_PASS);

    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &wifi_config));
    ESP_ERROR_CHECK(esp_wifi_start());

    xEventGroupWaitBits(wifi_event_group, WIFI_CONNECTED_BIT, pdFALSE, pdTRUE, portMAX_DELAY);
}

// ===============================
// 2. INISIALISASI I2S (INMP441)
// ===============================
static void init_i2s(void) {
    i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    ESP_ERROR_CHECK(i2s_new_channel(&chan_cfg, NULL, &rx_chan));

    i2s_std_config_t std_cfg = {};
    std_cfg.clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(16000);
    std_cfg.slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO);
    std_cfg.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;
    std_cfg.gpio_cfg.mclk = I2S_GPIO_UNUSED;
    std_cfg.gpio_cfg.bclk = (gpio_num_t)I2S_SCK_PIN;
    std_cfg.gpio_cfg.ws = (gpio_num_t)I2S_WS_PIN;
    std_cfg.gpio_cfg.dout = I2S_GPIO_UNUSED;
    std_cfg.gpio_cfg.din = (gpio_num_t)I2S_SD_PIN;

    ESP_ERROR_CHECK(i2s_channel_init_std_mode(rx_chan, &std_cfg));
    ESP_ERROR_CHECK(i2s_channel_enable(rx_chan));
}

// ===============================
// 3. WEBSOCKET EVENT HANDLER
// ===============================
static void websocket_event_handler(void *handler_args, esp_event_base_t base, int32_t event_id, void *event_data) {
    esp_websocket_event_data_t *data = (esp_websocket_event_data_t *)event_data;
    switch (event_id) {
        case WEBSOCKET_EVENT_CONNECTED:
            ESP_LOGI(TAG, "[WS] Terhubung ke Server Python!");
            break;
        case WEBSOCKET_EVENT_DATA:
            if (data->op_code == 0x01 && data->data_len > 0) {
                ESP_LOGI(TAG, "[Server Reply]: %.*s", data->data_len, (char *)data->data_ptr);
                set_led_state(LED_GREEN);
                vTaskDelay(pdMS_TO_TICKS(500));
                current_state = STATE_RESET_STANDBY;
            }
            break;
        case WEBSOCKET_EVENT_ERROR:
        case WEBSOCKET_EVENT_DISCONNECTED:
            if (current_state != STATE_WAIT_WAKEWORD) {
                current_state = STATE_RESET_STANDBY;
            }
            break;
    }
}

// ===============================
// 4. TASK UTAMA: AUDIO + MICROWAKEWORD + STREAMING
// ===============================
static void voice_task(void *arg) {
    struct FrontendConfig fe_cfg;
    FrontendFillConfigWithDefaults(&fe_cfg);

    struct FrontendState *fe_state = (struct FrontendState *)heap_caps_malloc(
        sizeof(struct FrontendState), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!fe_state || !FrontendPopulateState(&fe_cfg, fe_state, 16000)) {
        ESP_LOGE(TAG, "Gagal inisialisasi MicroFrontend!");
        vTaskDelete(NULL);
        return;
    }

    const tflite::Model *model = tflite::GetModel(MODEL_DATA_ARRAY);
    tflite::MicroMutableOpResolver<25> resolver;
    resolver.AddConv2D();
    resolver.AddDepthwiseConv2D();
    resolver.AddFullyConnected();
    resolver.AddReshape();
    resolver.AddQuantize();
    resolver.AddDequantize();
    resolver.AddStridedSlice();
    resolver.AddConcatenation();
    resolver.AddSplit();
    resolver.AddSplitV();
    resolver.AddLogistic();
    resolver.AddMul();
    resolver.AddAdd();
    resolver.AddSub();
    resolver.AddMean();
    resolver.AddPad();
    resolver.AddPack();
    resolver.AddShape();
    resolver.AddExpandDims();
    resolver.AddCallOnce();
    resolver.AddVarHandle();
    resolver.AddReadVariable();
    resolver.AddAssignVariable();

    constexpr size_t kArenaSize = 256 * 1024;
    uint8_t *tensor_arena = (uint8_t *)heap_caps_malloc(kArenaSize, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!tensor_arena) {
        ESP_LOGE(TAG, "Gagal alokasi PSRAM untuk Tensor Arena!");
        vTaskDelete(NULL);
        return;
    }

    tflite::MicroAllocator *allocator = tflite::MicroAllocator::Create(tensor_arena, kArenaSize);
    tflite::MicroResourceVariables *res_vars = tflite::MicroResourceVariables::Create(allocator, 24);
    tflite::MicroInterpreter interpreter(model, resolver, allocator, res_vars);

    if (interpreter.AllocateTensors() != kTfLiteOk) {
        ESP_LOGE(TAG, "AllocateTensors gagal!");
        vTaskDelete(NULL);
        return;
    }

    TfLiteTensor *input = interpreter.input(0);
    TfLiteTensor *output = interpreter.output(0);
    int stride_frames = input->dims->data[1];
    float input_scale = input->params.scale;
    int32_t input_zp = input->params.zero_point;
    float output_scale = output->params.scale;
    int32_t output_zp = output->params.zero_point;

    ESP_LOGI(TAG, "Model Loaded! Input shape: [1, %d, 40]", stride_frames);

    const int kStepSamples = 160;
    int32_t raw_buf[kStepSamples];
    int16_t pcm_buf[kStepSamples];
    size_t bytes_read = 0;

    float hp_prev_x = 0.0f, hp_prev_y = 0.0f;
    int frame_count = 0;
    float prob_window[SLIDING_WINDOW_SIZE] = {0};
    int window_idx = 0;

    int log_ticks = 0;
    int32_t period_peak = 0;
    float period_max_prob = 0.0f;

    int64_t stream_start_ms = 0, last_speech_ms = 0, wait_reply_start_ms = 0;

    set_led_state(LED_OFF);
    ESP_LOGI(TAG, "=== MICROWAKEWORD READY: Ucapkan 'Okay Jess' ===");

    while (1) {
        if (i2s_channel_read(rx_chan, raw_buf, sizeof(raw_buf), &bytes_read, portMAX_DELAY) != ESP_OK) {
            continue;
        }

        int64_t sum_sq = 0;
        for (int i = 0; i < kStepSamples; i++) {
            float x = (float)(raw_buf[i] >> 15);
            float y = x - hp_prev_x + 0.995f * hp_prev_y;
            hp_prev_x = x;
            hp_prev_y = y;

            int32_t val = std::clamp<int32_t>((int32_t)y, -32768, 32767);
            pcm_buf[i] = (int16_t)val;
            sum_sq += (int64_t)val * val;

            int32_t abs_val = std::abs(val);
            if (abs_val > period_peak) period_peak = abs_val;
        }

        int64_t now_ms = esp_timer_get_time() / 1000;

        switch (current_state) {
            case STATE_WAIT_WAKEWORD: {
                size_t num_samples_read = 0;
                struct FrontendOutput fe_out = FrontendProcessSamples(fe_state, pcm_buf, kStepSamples, &num_samples_read);

                if (fe_out.size == 40) {
                    int offset = frame_count * 40;
                    for (int i = 0; i < 40; i++) {
                        float feature_val = static_cast<float>(fe_out.values[i]) / 25.6f;
                        int32_t q_val = static_cast<int32_t>(std::round(feature_val / input_scale + input_zp));
                        if (input->type == kTfLiteInt8) {
                            input->data.int8[offset + i] = static_cast<int8_t>(std::clamp<int32_t>(q_val, -128, 127));
                        } else if (input->type == kTfLiteUInt8) {
                            input->data.uint8[offset + i] = static_cast<uint8_t>(std::clamp<int32_t>(q_val, 0, 255));
                        }
                    }
                    frame_count++;

                    if (frame_count >= stride_frames) {
                        frame_count = 0;
                        if (interpreter.Invoke() == kTfLiteOk) {
                            float prob = 0.0f;
                            if (output->type == kTfLiteInt8) {
                                prob = (output->data.int8[0] - output_zp) * output_scale;
                            } else if (output->type == kTfLiteUInt8) {
                                prob = (output->data.uint8[0] - output_zp) * output_scale;
                            } else if (output->type == kTfLiteFloat32) {
                                prob = output->data.f[0];
                            }

                            prob_window[window_idx] = prob;
                            window_idx = (window_idx + 1) % SLIDING_WINDOW_SIZE;

                            float avg_prob = 0.0f;
                            for (int w = 0; w < SLIDING_WINDOW_SIZE; w++) avg_prob += prob_window[w];
                            avg_prob /= SLIDING_WINDOW_SIZE;

                            if (avg_prob > period_max_prob) period_max_prob = avg_prob;

                            if (avg_prob >= PROB_CUTOFF) {
                                ESP_LOGI(TAG, "\n[WAKE WORD] 'Okay Jess' TERDETEKSI! (Score: %.2f)", avg_prob);
                                set_led_state(LED_YELLOW);
                                vTaskDelay(pdMS_TO_TICKS(250));

                                esp_websocket_client_start(ws_client);
                                stream_start_ms = esp_timer_get_time() / 1000;
                                last_speech_ms = stream_start_ms;
                                current_state = STATE_STREAMING_CMD;
                                set_led_state(LED_WHITE);
                                ESP_LOGI(TAG, "[Streaming...] Silakan ucapkan perintah AC!");
                            }
                        }
                    }
                }

                if (++log_ticks >= 200) {
                    ESP_LOGI(TAG, "[Standby] Mic Peak: %d | Max Score: %.2f (Cutoff: %.2f)",
                             (int)period_peak, period_max_prob, PROB_CUTOFF);
                    log_ticks = 0;
                    period_peak = 0;
                    period_max_prob = 0.0f;
                }
                break;
            }

            case STATE_STREAMING_CMD: {
                set_led_state(LED_WHITE);
                if (esp_websocket_client_is_connected(ws_client)) {
                    esp_websocket_client_send_bin(ws_client, (const char *)pcm_buf, sizeof(pcm_buf), portMAX_DELAY);
                }

                uint32_t rms = (uint32_t)std::sqrt(sum_sq / kStepSamples);
                if (rms > SPEECH_RMS_THRESH) {
                    last_speech_ms = now_ms;
                }

                if (((now_ms - last_speech_ms > SILENCE_TIMEOUT_MS) && (now_ms - stream_start_ms > MIN_RECORD_MS)) ||
                    (now_ms - stream_start_ms > MAX_RECORD_MS)) {
                    ESP_LOGI(TAG, "[Hening] Mengirim STOP_STREAM...");
                    if (esp_websocket_client_is_connected(ws_client)) {
                        const char *stop_msg = "{\"event\": \"STOP_STREAM\"}";
                        esp_websocket_client_send_text(ws_client, stop_msg, strlen(stop_msg), portMAX_DELAY);
                    }
                    wait_reply_start_ms = now_ms;
                    current_state = STATE_WAIT_RESPONSE;
                    set_led_state(LED_GREEN);
                }
                break;
            }

            case STATE_WAIT_RESPONSE:
                set_led_state(LED_GREEN);
                if (now_ms - wait_reply_start_ms > SERVER_TIMEOUT_MS) {
                    ESP_LOGW(TAG, "[Timeout] Server tidak merespons.");
                    current_state = STATE_RESET_STANDBY;
                }
                break;

            case STATE_RESET_STANDBY:
                set_led_state(LED_OFF);
                if (esp_websocket_client_is_connected(ws_client)) {
                    esp_websocket_client_stop(ws_client);
                }
                interpreter.Reset();
                FrontendReset(fe_state);
                memset(prob_window, 0, sizeof(prob_window));
                frame_count = 0;
                period_peak = 0;
                period_max_prob = 0.0f;
                current_state = STATE_WAIT_WAKEWORD;
                ESP_LOGI(TAG, "=== STANDBY: Ucapkan 'Okay Jess' ===");
                break;
        }
    }
}

extern "C" void app_main(void) {
    esp_err_t ret = nvs_flash_init();
    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        ret = nvs_flash_init();
    }
    ESP_ERROR_CHECK(ret);

    init_rgb_led();
    init_wifi();
    init_i2s();

    esp_websocket_client_config_t ws_cfg = {};
    ws_cfg.uri = WS_SERVER_URI;
    ws_cfg.reconnect_timeout_ms = 5000;
    ws_client = esp_websocket_client_init(&ws_cfg);
    esp_websocket_register_events(ws_client, WEBSOCKET_EVENT_ANY, websocket_event_handler, NULL);

    xTaskCreatePinnedToCore(voice_task, "voice_task", 32 * 1024, NULL, 5, NULL, 1);
}
