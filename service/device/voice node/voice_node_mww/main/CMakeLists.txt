idf_component_register(
    SRCS "main.cpp"
    INCLUDE_DIRS "."
    PRIV_REQUIRES
        esp_wifi
        esp_netif
        esp_event
        nvs_flash
        esp_driver_i2s
        esp_timer
        esp_psram
        esp_websocket_client
	esp_driver_gpio
        espressif__esp-tflite-micro
)
