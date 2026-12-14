# Asset licences — «Последний луч на ковре»

Only CC0, CC-BY and public-domain inputs are used. No Unsplash/Pexels/Pixabay-licensed files.
Image edits were made with ImageMagick 6 (Apache-2.0). Cat backgrounds were removed with
`rembg` 2.0.92 (MIT) using the U²-Net model (Apache-2.0).

| File | Source | Author | Licence | Changes |
| ---- | ------ | ------ | ------- | ------- |
| `assets/images/bg_morning.jpg` | [Home Entry](https://stocksnap.io/photo/home-entry-INLVQHXWTN) (via Openverse) | Kelly Ishmael | CC0 | Cropped/resized to 1280×720, JPEG q82. |
| `assets/images/bg_golden.jpg` | Same as `bg_morning.jpg` | Kelly Ishmael | CC0 | Cropped/resized, strong warm/golden colour grade, JPEG q82. |
| `assets/images/bg_hall.jpg` | [Wood Floor Hallway](https://www.flickr.com/photos/89135377@N03/8142185768) | Seward Construction CO | CC BY 2.0 | Cropped/resized to 1280×720, JPEG q82. |
| `assets/images/bg_hall_light.jpg` | Same as `bg_hall.jpg` | Seward Construction CO | CC BY 2.0 | Cropped/resized, warm tint + strong bottom light gradient, JPEG q82. |
| `assets/images/mars_morning.png` | [George the Stourbridge Junction Station Cat](https://commons.wikimedia.org/wiki/File:George_the_Stourbridge_Junction_Station_Cat.jpg) | S4xton | CC0 | Background removed, alpha-thresholded, trimmed, resized to 420 px high. |
| `assets/images/mars_soft.png` | [Ginger cat (14358857469) (cropped)](https://commons.wikimedia.org/wiki/File:Ginger_cat_(14358857469)_(cropped).jpg) | YuJeen | CC BY 2.0 | Background removed, alpha-thresholded, trimmed, resized to 420 px high. |
| `assets/images/mars_sniff.png` | [Ginger cat walking wilderness](https://www.rawpixel.com/image/6039719/photo-image-public-domain-cat-cute) (via Openverse) | Rawpixel (public-domain collection) | CC0 1.0 | Background removed, alpha-thresholded, trimmed, resized to 420 px high. |
| `assets/images/mars_proud.png` | [Stray cat asking for food](https://commons.wikimedia.org/wiki/File:Stray_cat_asking_for_food.jpg) | Drejwen | CC BY 4.0 | Background removed, alpha-thresholded, trimmed, resized to 420 px high. |
| `assets/fonts/LiberationSerif-Regular.ttf` | [Liberation Serif 2.1.5](https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5) | Google / Red Hat | SIL OFL 1.1 | Copied unchanged from `examples/demo` (Latin + Cyrillic). |
| `assets/fonts/LiberationSerif-LICENSE.txt` | Same release | Google / Red Hat | SIL OFL 1.1 | Upstream licence text. |

The four Марс poses are four different but visually similar ginger/white tabby photos (no
same-cat series with a transparent-background-friendly licence was available from the sources
searched); all were cut out with the same U²-Net/rembg pipeline and scaled to a consistent 420 px height.
CC BY photo credits are recorded here; the exported `licenses/` folder currently carries the font
and player notices, not these photo credits (separate packaging follow-up).
