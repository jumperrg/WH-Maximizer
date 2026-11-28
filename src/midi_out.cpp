#include "midi_out.h"
#include "config.h"
#include <MIDI.h>

// UART2 on free pins (MIDI_TX_GPIO / MIDI_RX_GPIO, build_flags in platformio.ini): its default pins (16 / 17)
// collide with the T-Display (GPIO16 = TFT_DC) and with the WT32-SC01 PSRAM. RX: the MIDI clock (tempo.cpp).

// The MIDI library calls begin (31250) on the port, which would open UART2 on its default pins,
// so it gets this wrapper that opens it on the pins above.
class MidiUart {
public:
    void begin (unsigned long baud) { Serial2.begin (baud, SERIAL_8N1, MIDI_RX_GPIO, MIDI_TX_GPIO); }
    size_t write (uint8_t b) { return Serial2.write (b); }
    int read () { return Serial2.read (); }
    int available () { return Serial2.available (); }
};

static MidiUart midiUart;
static MIDI_NAMESPACE::SerialMIDI<MidiUart> midiTransport (midiUart);
static MIDI_NAMESPACE::MidiInterface<MIDI_NAMESPACE::SerialMIDI<MidiUart>> midiPort (midiTransport);

static int lastValue = -1, lastChannel = -1, lastCC = -1;

void midiBegin () {
    midiPort.begin (MIDI_CHANNEL_OMNI);
    midiPort.turnThruOff ();
}

void midiSendValue (int value) {
    int channel = configMidiChannel (), cc = configMidiCC ();
    if (value == lastValue && channel == lastChannel && cc == lastCC)
        return;
    midiPort.sendControlChange (cc, value, channel);
    lastValue = value;
    lastChannel = channel;
    lastCC = cc;
}
