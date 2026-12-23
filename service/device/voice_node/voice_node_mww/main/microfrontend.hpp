#pragma once

#include <cmath>
#include <cstdint>
#include <cstring>
#include <algorithm>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

struct FrontendConfig {
    struct { int size_ms; int step_size_ms; } window;
    struct { int num_channels; float lower_band_limit; float upper_band_limit; } filterbank;
    struct { int smoothing_bits; float even_smoothing; float odd_smoothing; float min_signal_remaining; } noise_reduction;
    struct { int enable_pcan; float strength; float offset; int gain_bits; } pcan_gain_control;
    struct { int enable_log; int scale_shift; } log_scale;
};

struct FrontendOutput {
    const uint16_t *values;
    size_t size;
};

struct FrontendState {
    FrontendConfig cfg;
    int sample_rate;
    int window_size;
    int step_size;
    int16_t history[512];
    int history_len;
    float hann_win[512];
    float fft_cos[256];
    float fft_sin[256];
    float mel_weights[40][257];
    float noise_est[40];
    uint16_t output_vals[40];
    float re[512];
    float im[512];
    float power[257];
};

inline void FrontendFillConfigWithDefaults(struct FrontendConfig *cfg) {
    memset(cfg, 0, sizeof(FrontendConfig));
    cfg->window.size_ms = 30;
    cfg->window.step_size_ms = 10;
    cfg->filterbank.num_channels = 40;
    cfg->filterbank.lower_band_limit = 125.0f;
    cfg->filterbank.upper_band_limit = 7500.0f;
    cfg->noise_reduction.smoothing_bits = 10;
    cfg->noise_reduction.even_smoothing = 0.025f;
    cfg->noise_reduction.odd_smoothing = 0.06f;
    cfg->noise_reduction.min_signal_remaining = 0.05f;
    cfg->pcan_gain_control.enable_pcan = 1;
    cfg->pcan_gain_control.strength = 0.95f;
    cfg->pcan_gain_control.offset = 80.0f;
    cfg->pcan_gain_control.gain_bits = 21;
    cfg->log_scale.enable_log = 1;
    cfg->log_scale.scale_shift = 6;
}

inline void FrontendReset(struct FrontendState *state) {
    state->history_len = 0;
    memset(state->history, 0, sizeof(state->history));
    memset(state->noise_est, 0, sizeof(state->noise_est));
    memset(state->output_vals, 0, sizeof(state->output_vals));
}

inline bool FrontendPopulateState(const struct FrontendConfig *cfg, struct FrontendState *state, int sample_rate) {
    state->cfg = *cfg;
    state->sample_rate = sample_rate;
    state->window_size = (sample_rate * cfg->window.size_ms) / 1000;
    state->step_size = (sample_rate * cfg->window.step_size_ms) / 1000;
    if (state->window_size > 512 || cfg->filterbank.num_channels != 40) return false;

    FrontendReset(state);

    for (int i = 0; i < state->window_size; i++) {
        state->hann_win[i] = 0.5f - 0.5f * cosf(2.0f * (float)M_PI * (i + 0.5f) / (float)state->window_size);
    }
    for (int i = 0; i < 256; i++) {
        float angle = -2.0f * (float)M_PI * (float)i / 512.0f;
        state->fft_cos[i] = cosf(angle);
        state->fft_sin[i] = sinf(angle);
    }

    auto hz_to_mel = [](float hz) { return 1127.0f * logf(1.0f + hz / 700.0f); };
    float mel_low = hz_to_mel(cfg->filterbank.lower_band_limit);
    float mel_high = hz_to_mel(cfg->filterbank.upper_band_limit);
    float mel_pts[42];
    for (int i = 0; i < 42; i++) {
        mel_pts[i] = mel_low + (mel_high - mel_low) * (float)i / 41.0f;
    }

    memset(state->mel_weights, 0, sizeof(state->mel_weights));
    for (int k = 0; k <= 256; k++) {
        float freq = (float)k * (float)sample_rate / 512.0f;
        float mel = hz_to_mel(freq);
        for (int c = 0; c < 40; c++) {
            if (mel >= mel_pts[c] && mel <= mel_pts[c + 1]) {
                state->mel_weights[c][k] = (mel - mel_pts[c]) / (mel_pts[c + 1] - mel_pts[c]);
            } else if (mel > mel_pts[c + 1] && mel <= mel_pts[c + 2]) {
                state->mel_weights[c][k] = (mel_pts[c + 2] - mel) / (mel_pts[c + 2] - mel_pts[c + 1]);
            }
        }
    }
    return true;
}

inline struct FrontendOutput FrontendProcessSamples(struct FrontendState *state, const int16_t *samples, size_t num_samples, size_t *num_samples_read) {
    struct FrontendOutput out = {nullptr, 0};
    int to_copy = std::min<int>((int)num_samples, state->window_size - state->history_len);
    memcpy(state->history + state->history_len, samples, to_copy * sizeof(int16_t));
    state->history_len += to_copy;
    if (num_samples_read) *num_samples_read = (size_t)to_copy;

    if (state->history_len < state->window_size) {
        return out;
    }

    float *re = state->re;
    float *im = state->im;
    float *power = state->power;
    memset(re, 0, 512 * sizeof(float));
    memset(im, 0, 512 * sizeof(float));

    for (int i = 0; i < state->window_size; i++) {
        re[i] = (float)state->history[i] * state->hann_win[i];
    }

    for (int i = 1, j = 0; i < 512; i++) {
        int bit = 256;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
            std::swap(re[i], re[j]);
            std::swap(im[i], im[j]);
        }
    }
    for (int len = 2; len <= 512; len <<= 1) {
        int half = len >> 1;
        int step = 512 / len;
        for (int i = 0; i < 512; i += len) {
            for (int k = 0; k < half; k++) {
                float c = state->fft_cos[k * step];
                float s = state->fft_sin[k * step];
                float tre = re[i + k + half] * c - im[i + k + half] * s;
                float tim = re[i + k + half] * s + im[i + k + half] * c;
                re[i + k + half] = re[i + k] - tre;
                im[i + k + half] = im[i + k] - tim;
                re[i + k] += tre;
                im[i + k] += tim;
            }
        }
    }

    const float inv_n = 1.0f / 512.0f;
    for (int k = 0; k <= 256; k++) {
        float rk = re[k] * inv_n;
        float ik = im[k] * inv_n;
        power[k] = rk * rk + ik * ik;
    }

    for (int c = 0; c < 40; c++) {
        float energy = 0.0f;
        for (int k = 0; k <= 256; k++) {
            energy += power[k] * state->mel_weights[c][k];
        }
        float mag = sqrtf(std::max(energy, 0.0f));

        float smooth = (c % 2 == 0) ? state->cfg.noise_reduction.even_smoothing : state->cfg.noise_reduction.odd_smoothing;
        state->noise_est[c] = (1.0f - smooth) * state->noise_est[c] + smooth * mag;
        float cleaned = std::max(mag - state->noise_est[c], state->cfg.noise_reduction.min_signal_remaining * mag);

        float val = cleaned;
        if (state->cfg.pcan_gain_control.enable_pcan) {
            float gain = powf(state->noise_est[c] + state->cfg.pcan_gain_control.offset, -state->cfg.pcan_gain_control.strength);
            val = cleaned * gain * 32.0f;
        }

        if (state->cfg.log_scale.enable_log) {
            float logged = logf(std::max(val, 1.0f)) * (float)(1 << state->cfg.log_scale.scale_shift);
            state->output_vals[c] = (uint16_t)std::clamp(logged, 0.0f, 65535.0f);
        } else {
            state->output_vals[c] = (uint16_t)std::clamp(val, 0.0f, 65535.0f);
        }
    }

    int remain = state->window_size - state->step_size;
    memmove(state->history, state->history + state->step_size, remain * sizeof(int16_t));
    state->history_len = remain;

    out.values = state->output_vals;
    out.size = 40;
    return out;
}
