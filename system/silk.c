/* Turns a WeChat voice message into sound: SILK on standard input, 24 kHz 16 bit mono on standard output.
   The decoder is the one printed in draft-vos-silk-02, see silk.sh. It is from 2010 and reads past its tables when a file is damaged,
   so it runs only in its box, homecore-silk@.service. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "SKP_Silk_SDK_API.h"

#define START 9
static unsigned char in[4 << 20];                     /* WeChat's messages have at most 60 seconds, less than 1 MB */

int main(void) {
    size_t size = fread(in, 1, sizeof in, stdin), at = in[0] == 2;       /* WeChat puts this byte before the usual start */
    SKP_SILK_SDK_DecControlStruct control = {.sampleRate = 24000};
    SKP_int32 bytes;
    if (size < at + START || memcmp(in + at, "#!SILK_V3", START)) return 1;
    SKP_Silk_SDK_Get_Decoder_Size(&bytes);
    void *decoder = calloc(1, bytes);
    if (!decoder || SKP_Silk_SDK_InitDecoder(decoder)) return 1;
    for (at += START; at + 2 <= size;) {
        size_t length = in[at] | in[at + 1] << 8;
        at += 2;
        if (length > size - at) break;                /* 0xffff is the end */
        int frames = 0;
        do {
            SKP_int16 sound[960], samples = 480;      /* 20 ms */
            if (SKP_Silk_SDK_Decode(decoder, &control, length == 0, in + at, length, sound, &samples)) break;
            fwrite(sound, 2, samples, stdout);
        } while (control.moreInternalDecoderFrames && ++frames < SILK_MAX_FRAMES_PER_PACKET);
        at += length;
    }
    return 0;
}
