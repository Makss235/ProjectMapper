#include "widget.h"

namespace ui {
int Widget::draw() const {
    return 7;
}

void Widget::set(int value) {
    (void)value;
}

void Widget::set(const Device& device) {
    (void)device;
}
}
