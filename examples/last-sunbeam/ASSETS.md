# Asset licences — «Последний луч на ковре»

Only CC0, CC-BY and public-domain inputs are used. No Unsplash/Pexels/Pixabay-licensed files.
Image edits were made with ImageMagick 6 (Apache-2.0). Cat backgrounds were removed with
`rembg` 2.0.92 (MIT) using the U²-Net (Apache-2.0) and BiRefNet-general (MIT) models.

| File | Source | Author | Licence | Changes |
| ---- | ------ | ------ | ------- | ------- |
| `assets/images/bg_morning.jpg` | [Home Entry](https://stocksnap.io/photo/home-entry-INLVQHXWTN) (via Openverse) | Kelly Ishmael | CC0 | Cropped/resized to 1280×720, JPEG q82. |
| `assets/images/bg_golden.jpg` | Same as `bg_morning.jpg` | Kelly Ishmael | CC0 | Cropped/resized, strong warm/golden colour grade, JPEG q82. |
| `assets/images/bg_hall.jpg` | [Wood Floor Hallway](https://www.flickr.com/photos/89135377@N03/8142185768) | Seward Construction CO | CC BY 2.0 | Cropped 1024×576+0+96, resized to 1280×720, cooler grade, JPEG q82. |
| `assets/images/bg_hall_light.jpg` | Same as `bg_hall.jpg` | Seward Construction CO | CC BY 2.0 | Warm grade plus soft screen light from the open left door; JPEG q82. |
| `assets/images/mars_morning.png` | [George the Stourbridge Junction Station Cat](https://commons.wikimedia.org/wiki/File:George_the_Stourbridge_Junction_Station_Cat.jpg) | S4xton | CC0 | Background removed (rembg 2.0.92 + U²-Net alpha matting, 2 px erode), placed on a 700×600 transparent stage, 220–280 px visible cat. |
| `assets/images/mars_soft.png` | [Koh Lipe, Thailand - Sitting ginger cat](https://commons.wikimedia.org/wiki/File:Koh_Lipe,_Thailand_-_Sitting_ginger_cat.jpg) | Sharon Hahn Darlin | CC BY 2.0 | Background removed (rembg 2.0.92 + BiRefNet-general, 3 px erode), 700×600 transparent stage, 230 px visible loaf, paws tucked, soft contact shadow. |
| `assets/images/mars_sniff.png` | [Gillie on porch](https://www.flickr.com/photos/photofarmer/366251850) | photofarmer | CC BY 2.0 | Background removed (rembg 2.0.92 + BiRefNet-general, 3 px erode), 700×600 transparent stage, 160 px visible cat, baseline at 360 for the foreground corridor floor; all four paws visible. |
| `assets/images/mars_proud.png` | [Ginger cat walking wilderness (image 4)](https://www.rawpixel.com/image/6027088/photo-image-public-domain-cat-cute) | Rawpixel public-domain collection | CC0 1.0 | Background removed with the U²-Net pipeline, scaled to 120 px visible, 700×600 transparent stage, baseline at 360 for the foreground corridor floor; cat walking toward camera, head raised, eyes visible. |
| `assets/fonts/LiberationSerif-Regular.ttf` | [Liberation Serif 2.1.5](https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5) | Google / Red Hat | SIL OFL 1.1 | Copied unchanged from `examples/demo` (Latin + Cyrillic). |
| `assets/fonts/LiberationSerif-LICENSE.txt` | Same release | Google / Red Hat | SIL OFL 1.1 | Upstream licence text. |

The morning pose is a sitting ginger cat (George, CC0); the soft loaf is Koh Lipe by Sharon
Hahn Darlin (CC BY 2.0); sniff is Gillie on porch by photofarmer (CC BY 2.0); proud is
Rawpixel public-domain image 4. Cats are cut out with rembg and placed on a transparent
700×600 stage; the corridor cats are smaller and sit lower in the stage so their paws meet
the foreground floor above the dialogue box. The hallway is a CC BY 2.0 photo by Seward
Construction CO. All photo credit lines are in this table; exports ship this file as
`licenses/CREDITS.md`.
