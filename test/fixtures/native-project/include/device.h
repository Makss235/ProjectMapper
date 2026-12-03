#ifndef DEVICE_H
#define DEVICE_H

/** Operating state reported by a device. */
typedef enum DeviceState {
    DEVICE_READY,
    DEVICE_BUSY
} DeviceState;

typedef struct Device {
    DeviceState state;
    struct Device *next;
    int (*poll)(int);
} Device;

void device_reset(Device *device);

#endif
