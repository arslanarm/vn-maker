# Asset licences — «Последний луч на ковре»

Only CC0, CC-BY and public-domain inputs are used. No Unsplash/Pexels/Pixabay-licensed files.
Image edits were made with ImageMagick 6 (Apache-2.0). Cat backgrounds were removed with
`rembg` 2.0.92 (MIT) using the U²-Net model (Apache-2.0).

| File | Source | Author | Licence | Changes |
| ---- | ------ | ------ | ------- | ------- |
| `assets/images/bg_morning.jpg` | [Home Entry](https://stocksnap.io/photo/home-entry-INLVQHXWTN) (via Openverse) | Kelly Ishmael | CC0 | Cropped/resized to 1280×720, JPEG q82. |
| `assets/images/bg_golden.jpg` | Same as `bg_morning.jpg` | Kelly Ishmael | CC0 | Cropped/resized, strong warm/golden colour grade, JPEG q82. |
| `assets/images/bg_hall.jpg` | [Home Entry](https://stocksnap.io/photo/home-entry-INLVQHXWTN) (960px original) | Kelly Ishmael | CC0 | Cropped/resized to 1280×720, cooler grade, JPEG q82. |
| `assets/images/bg_hall_light.jpg` | Same as `bg_hall.jpg` | Kelly Ishmael | CC0 | Cropped/resized, warm tint + soft light trapezoid above the dialogue, JPEG q82. |
| `assets/images/mars_morning.png` | [George the Stourbridge Junction Station Cat](https://commons.wikimedia.org/wiki/File:George_the_Stourbridge_Junction_Station_Cat.jpg) | S4xton | CC0 | Background removed (rembg 2.0.92 + U²-Net alpha matting, 2 px erode), placed on a 700×600 transparent stage, 220–280 px visible cat. |
| `assets/images/mars_soft.png` | [Koh Lipe, Thailand - Sitting ginger cat](https://commons.wikimedia.org/wiki/File:Koh_Lipe,_Thailand_-_Sitting_ginger_cat.jpg) | Sharon Hahn Darlin | CC BY 2.0 | Background removed (same pipeline), 700×600 transparent stage, 250 px visible cat, paws tucked, soft contact shadow. |
| `assets/images/mars_sniff.png` | [Ginger cat walking wilderness (image 3)](https://www.rawpixel.com/image/6027054/photo-image-public-domain-cat-cute) | Rawpixel public-domain collection | CC0 1.0 | Background removed (same pipeline), 700×600 transparent stage, 220–280 px visible cat. |
| `assets/images/mars_proud.png` | [Ginger cat walking wilderness (image 4)](https://www.rawpixel.com/image/6027088/photo-image-public-domain-cat-cute) | Rawpixel public-domain collection | CC0 1.0 | Background removed (same pipeline), 700×600 transparent stage, 220–280 px visible cat. |
| `assets/fonts/LiberationSerif-Regular.ttf` | [Liberation Serif 2.1.5](https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5) | Google / Red Hat | SIL OFL 1.1 | Copied unchanged from `examples/demo` (Latin + Cyrillic). |
| `assets/fonts/LiberationSerif-LICENSE.txt` | Same release | Google / Red Hat | SIL OFL 1.1 | Upstream licence text. |

The morning pose is a sitting ginger cat (George, CC0); the soft/lying pose is a CC BY 2.0 ginger
cat by Sharon Hahn Darlin (Koh Lipe); sniff/proud are from the same Rawpixel public-domain
ginger-cat series. All are cut out with the same U²-Net/rembg pipeline and
placed on a transparent 700×600 stage so the player's fixed sprite height leaves the cat above
the dialogue box. All image sources are CC0/public domain except the CC BY 2.0 soft pose; the exported `licenses/` folder
currently carries the font and player notices, not the source photo credits (separate packaging
follow-up).
