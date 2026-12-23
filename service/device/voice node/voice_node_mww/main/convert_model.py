with open("okay_jess.tflite", "rb") as f:
    data = f.read()

with open("model_data.h", "w") as out:
    out.write("#pragma once\n\n")
    out.write("alignas(16) const unsigned char g_wakeword_model[] = {\n")
    for i in range(0, len(data), 12):
        chunk = ", ".join(f"0x{b:02x}" for b in data[i:i+12])
        out.write(f"  {chunk},\n")
    out.write("};\n")
    out.write(f"const unsigned int g_wakeword_model_len = {len(data)};\n")

print("Berhasil membuat model_data.h!")
