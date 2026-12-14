# Asset licences — «Последний луч на ковре»

Only CC0, CC-BY and public-domain inputs are used. No Unsplash/Pexels/Pixabay-licensed files.
Image edits were made with ImageMagick 6 (Apache-2.0). Cat backgrounds were removed with
`rembg` 2.0.92 (MIT) using the U²-Net and BiRefNet-general models.

| File | Source | Author | Licence | Changes |
| ---- | ------ | ------ | ------- | ------- |
| `assets/images/bg_morning.jpg` | [Home Entry](https://stocksnap.io/photo/home-entry-INLVQHXWTN) (via Openverse) | Kelly Ishmael | CC0 | Cropped/resized to 1280×720, JPEG q82. |
| `assets/images/bg_golden.jpg` | Same as `bg_morning.jpg` | Kelly Ishmael | CC0 | Cropped/resized, strong warm/golden colour grade, JPEG q82. |
| `assets/images/bg_hall.jpg` | [Wood Floor Hallway](https://www.flickr.com/photos/89135377@N03/8142185768) | Seward Construction CO | CC BY 2.0 | Cropped 1024×576+0+96, resized to 1280×720, cooler grade, JPEG q82. |
| `assets/images/bg_hall_light.jpg` | Same as `bg_hall.jpg` | Seward Construction CO | CC BY 2.0 | Warm grade plus soft screen light from the open left door; JPEG q82. |
| `assets/images/mars_morning.png` | [George the Stourbridge Junction Station Cat](https://commons.wikimedia.org/wiki/File:George_the_Stourbridge_Junction_Station_Cat.jpg) | S4xton | CC0 | Background removed (rembg 2.0.92 + U²-Net alpha matting, 2 px erode), placed on a 700×600 transparent stage, 220–280 px visible cat. |
| `assets/images/mars_soft.png` | [Ginger at rest](https://www.flickr.com/photos/61132483@N00/4507866381) | Elsie esq. | CC BY 2.0 | Background removed (rembg 2.0.92 + BiRefNet-general, 3 px erode), 700×600 transparent stage, 205 px visible cat, soft contact shadow; full body, paws and tail. |
| `assets/images/mars_sniff.png` | [Ginger cat walking wilderness (image 2)](https://www.rawpixel.com/image/6027273/photo-image-public-domain-cat-cute) | Rawpixel public-domain collection | CC0 1.0 | Background removed (same pipeline), 3 px erode, flipped horizontally, 700×600 transparent stage, 235 px visible cat; all four paws visible. |
| `assets/images/mars_proud.png` | [Ginger cat walking wilderness (image 2)](https://www.rawpixel.com/image/6027273/photo-image-public-domain-cat-cute) | Rawpixel public-domain collection | CC0 1.0 | Background removed (same pipeline), 3 px erode, 700×600 transparent stage, 235 px visible cat; all four paws visible. |
| `assets/fonts/LiberationSerif-Regular.ttf` | [Liberation Serif 2.1.5](https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5) | Google / Red Hat | SIL OFL 1.1 | Copied unchanged from `examples/demo` (Latin + Cyrillic). |
| `assets/fonts/LiberationSerif-LICENSE.txt` | Same release | Google / Red Hat | SIL OFL 1.1 | Upstream licence text. |

The morning pose is a sitting ginger cat (George, CC0); the soft/lying pose is a CC BY 2.0
ginger cat by Elsie esq.; sniff/proud are from the same Rawpixel public-domain ginger-cat
series. Cats are cut out with rembg and placed on a transparent 700×600 stage so the player's
fixed sprite height leaves them above the dialogue box. The hallway is a CC BY 2.0 photo by
Seward Construction CO. All photo credit lines are in this table; exports ship this file as
`licenses/CREDITS.md`.
