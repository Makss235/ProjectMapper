#pragma once
#include "device.h"

namespace ui {
/** Base widget interface. */
struct Drawable {
    virtual int draw() const = 0;
};

class Widget : public Drawable {
public:
    int draw() const override;
    void set(int value);
    void set(const Device& device);

private:
    Device *device{};
    DeviceState states[2]{};
};
}
