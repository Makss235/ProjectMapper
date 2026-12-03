#include "device.h"

void device_reset(Device *device) {
    device->state = DEVICE_READY;
}
