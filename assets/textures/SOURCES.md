# Planet imagery used by ASTRA LAB 2.0

All maps are equirectangular (longitude -180..180, north at the top) and were resized for the app. They are visual only and never used by the physics.

| File | What | Origin |
|---|---|---|
| earth-color.jpg | Earth colour, cloud-free | NASA Blue Marble (NASA Earth Observatory, public domain), as distributed in the examples of the `three-globe` npm package (MIT) |
| earth-night.jpg | City lights | NASA Black Marble / Earth at Night (public domain), same package |
| earth-water.png | Ocean mask (white = water) | `three-globe` examples, derived from NASA data |
| earth-height.png | Relief (grey) | `three-globe` examples (earth-topology), derived from NASA elevation data |
| moon-color.jpg | Moon colour | Lunar Reconnaissance Orbiter global mosaic (NASA/GSFC/ASU), as distributed in the examples of the `globe.gl` npm package (MIT) |
| moon-height.jpg | Moon relief (grey) | `globe.gl` examples (lunar bump map) |

To switch the imagery off: `localStorage.setItem('astra.photoTex', '0')` in the developer console.

## Added in 2.4

| File | What | Origin |
|---|---|---|
| earth-color-4k.jpg | Earth colour, 4096 x 2048 | NASA Blue Marble (public domain), as bundled in the `earth-visualization` npm package (MIT) |
| earth-clouds.jpg | Real cloud cover (grey), 4096 x 2048 | NASA satellite cloud composite (public domain), same package |
| earth-height-2k.png | Relief, 2048 x 1024 | NASA elevation data, same package |
| earth-water-2k.png | Ocean mask, 2048 x 1024 | NASA land/ocean data, same package |

The app uses these at "high" and "medium" graphics quality; the older, smaller files stay as the fallback.

## Added in 3.0

| File | What | Origin |
|---|---|---|
| mars-color.jpg | Mars colour, 4096 x 2048 | Viking orbiter colour mosaic, 925 m (NASA/JPL/USGS Astrogeology, public domain), `asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mars_Viking_ClrMosaic_global_925m.tif`, averaged down |
| mars-height.png | Mars heights (grey, -8.2 to 21.3 km), 1440 x 720 | Mars Orbiter Laser Altimeter, 463 m elevation model (NASA/GSFC/USGS, public domain), `Mars_MGS_MOLA_DEM_mosaic_global_463m.tif`, same archive, sampled |
