# Space impulse responses

Five synthesised IRs, CC0, no credit needed. Supplied for chapter 2's audio.

| file | space | length | character |
| --- | --- | --- | --- |
| corridor.wav | corridor | 1.3 s | ringing, hard slap off the side walls |
| classroom.wav | classroom | 0.56 s | short and dead |
| ward.wav | ward | 2.15 s | big and slow |
| stairwell.wav | stairwell | 0.98 s | metallic, fast flutter |
| outside.wav | outside | 0.27 s | almost nothing, so the switch into the corridor is audible |

Wiring: one ConvolverNode per space, wet gain starting at 1.0, pulled under the
dry for a corridor voice. Crossfade two convolvers over about 0.4 s when she
moves between spaces rather than swapping the buffer, or it clicks.

A 24 s corridor room tone loop exists for an ambience bed; ask for the MP3.
