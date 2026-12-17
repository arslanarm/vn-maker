//! Materials for premultiplied render-target compositing, white glyph masks
//! (faux italic) and caption outline copies.
//!
//! Macroquad's default pipeline uses `SRC_ALPHA` for RGB, which multiplies a
//! premultiplied texture a second time and darkens soft edges/glows. Glyph
//! masks are white alpha textures; sampling them as an alpha mask and writing
//! premultiplied vertex colour avoids 8-bit RGB/alpha drift. Outline copies
//! also discard faint coverage so dense rings do not accumulate grey bands.

use std::cell::{Cell, RefCell};

use macroquad::material::{
    gl_use_default_material, gl_use_material, load_material, Material, MaterialParams,
};
use macroquad::miniquad::{BlendFactor, BlendState, BlendValue, Equation, PipelineParams};
use macroquad::prelude::*;

const VERTEX: &str = r#"#version 100
attribute vec3 position;
attribute vec2 texcoord;
attribute vec4 color0;

varying lowp vec2 uv;
varying lowp vec4 color;

uniform mat4 Model;
uniform mat4 Projection;

void main() {
    gl_Position = Projection * Model * vec4(position, 1);
    color = color0 / 255.0;
    uv = texcoord;
}"#;

const FRAGMENT_PREMULT: &str = r#"#version 100
varying lowp vec4 color;
varying lowp vec2 uv;

uniform sampler2D Texture;

void main() {
    lowp vec4 c = vec4(color.rgb * color.a, color.a);
    gl_FragColor = c * texture2D(Texture, uv);
}"#;

const FRAGMENT_MASK: &str = r#"#version 100
varying lowp vec4 color;
varying lowp vec2 uv;

uniform sampler2D Texture;

void main() {
    lowp float a = texture2D(Texture, uv).a * color.a;
    gl_FragColor = vec4(color.rgb * a, a);
}"#;

const FRAGMENT_OUTLINE: &str = r#"#version 100
varying lowp vec4 color;
varying lowp vec2 uv;

uniform sampler2D Texture;

void main() {
    lowp float coverage = texture2D(Texture, uv).a;
    if (coverage < 0.10) {
        discard;
    }
    lowp float a = coverage * color.a;
    gl_FragColor = vec4(color.rgb * a, a);
}"#;

macro_rules! metal_program {
    ($fragment:literal) => {
        concat!(
            r#"
#include <metal_stdlib>
using namespace metal;

struct Uniforms
{
    float4x4 Model;
    float4x4 Projection;
};

struct Vertex
{
    float3 position    [[attribute(0)]];
    float2 texcoord    [[attribute(1)]];
    float4 color0      [[attribute(2)]];
};

struct RasterizerData
{
    float4 position [[position]];
    float4 color [[user(locn0)]];
    float2 uv [[user(locn1)]];
};

vertex RasterizerData vertexShader(Vertex v [[stage_in]], constant Uniforms& uniforms [[buffer(0)]])
{
    RasterizerData out;
    out.position = uniforms.Model * uniforms.Projection * float4(v.position, 1);
    out.color = v.color0 / 255.0;
    out.uv = v.texcoord;
    return out;
}
"#,
            $fragment
        )
    };
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const METAL_PREMULT: &str = metal_program!(
    r#"
fragment float4 fragmentShader(RasterizerData in [[stage_in]], texture2d<float> tex [[texture(0)]], sampler texSmplr [[sampler(0)]])
{
    float4 c = float4(in.color.rgb * in.color.a, in.color.a);
    return c * tex.sample(texSmplr, in.uv);
}
"#
);

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const METAL_MASK: &str = metal_program!(
    r#"
fragment float4 fragmentShader(RasterizerData in [[stage_in]], texture2d<float> tex [[texture(0)]], sampler texSmplr [[sampler(0)]])
{
    float a = tex.sample(texSmplr, in.uv).a * in.color.a;
    return float4(in.color.rgb * a, a);
}
"#
);

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const METAL_OUTLINE: &str = metal_program!(
    r#"
fragment float4 fragmentShader(RasterizerData in [[stage_in]], texture2d<float> tex [[texture(0)]], sampler texSmplr [[sampler(0)]])
{
    float coverage = tex.sample(texSmplr, in.uv).a;
    if (coverage < 0.10) {
        discard_fragment();
    }
    float a = coverage * in.color.a;
    return float4(in.color.rgb * a, a);
}
"#
);

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Kind {
    Premult,
    Mask,
    Outline,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Surface {
    Premult,
    Mask,
    Outline,
}

fn kind_for(surface: Surface) -> Kind {
    match surface {
        Surface::Premult => Kind::Premult,
        Surface::Mask => Kind::Mask,
        Surface::Outline => Kind::Outline,
    }
}

struct Materials {
    premult: Option<Option<Material>>,
    mask: Option<Option<Material>>,
    outline: Option<Option<Material>>,
}

impl Materials {
    const fn new() -> Self {
        Self {
            premult: None,
            mask: None,
            outline: None,
        }
    }
}

thread_local! {
    static MATERIALS: RefCell<Materials> = const { RefCell::new(Materials::new()) };
    static ACTIVE: Cell<Option<Kind>> = const { Cell::new(None) };
}

fn make_material(kind: Kind) -> Option<Material> {
    let blend = BlendState::new(
        Equation::Add,
        BlendFactor::One,
        BlendFactor::OneMinusValue(BlendValue::SourceAlpha),
    );
    let params = MaterialParams {
        pipeline_params: PipelineParams {
            color_blend: Some(blend),
            alpha_blend: Some(blend),
            ..Default::default()
        },
        ..Default::default()
    };
    #[cfg(target_os = "macos")]
    let shader = ShaderSource::Msl {
        program: match kind {
            Kind::Premult => METAL_PREMULT,
            Kind::Mask => METAL_MASK,
            Kind::Outline => METAL_OUTLINE,
        },
    };
    #[cfg(not(target_os = "macos"))]
    let shader = ShaderSource::Glsl {
        vertex: VERTEX,
        fragment: match kind {
            Kind::Premult => FRAGMENT_PREMULT,
            Kind::Mask => FRAGMENT_MASK,
            Kind::Outline => FRAGMENT_OUTLINE,
        },
    };
    load_material(shader, params).ok()
}

fn begin(kind: Kind) {
    ACTIVE.with(|active| {
        if active.get().is_some() {
            return;
        }
        MATERIALS.with(|cell| {
            let mut mats = cell.borrow_mut();
            let slot = match kind {
                Kind::Premult => &mut mats.premult,
                Kind::Mask => &mut mats.mask,
                Kind::Outline => &mut mats.outline,
            };
            if slot.is_none() {
                *slot = Some(make_material(kind));
            }
            if let Some(Some(material)) = slot.as_ref() {
                gl_use_material(material);
                active.set(Some(kind));
            }
        });
    });
}

fn end() {
    ACTIVE.with(|active| {
        if active.replace(None).is_some() {
            gl_use_default_material();
        }
    });
}

/// Start a run of glyph-mask quads (faux italic RTs): colour is applied as an
/// alpha mask, so partially transparent vertex colours stay premultiplied.
pub(crate) fn begin_mask() {
    begin(kind_for(Surface::Mask));
}

pub(crate) fn end_mask() {
    end();
}

/// Draw caption outline copies: alpha-mask glyphs with faint coverage culled.
pub(crate) fn begin_outline() {
    begin(kind_for(Surface::Outline));
}

pub(crate) fn end_outline() {
    end();
}

/// Draw a mesh whose texture carries premultiplied alpha.
pub(crate) fn draw_mesh_premultiplied(mesh: &Mesh) {
    if ACTIVE.with(|active| active.get().is_some()) {
        draw_mesh(mesh);
        return;
    }
    begin(kind_for(Surface::Premult));
    draw_mesh(mesh);
    end();
}

/// Draw a white glyph-mask mesh with the given (possibly translucent) colour.
pub(crate) fn draw_mesh_mask(mesh: &Mesh) {
    if ACTIVE.with(|active| active.get().is_some()) {
        draw_mesh(mesh);
        return;
    }
    begin(kind_for(Surface::Mask));
    draw_mesh(mesh);
    end();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metal_programs_define_vertex_and_fragment_entry_points() {
        for program in [METAL_PREMULT, METAL_MASK, METAL_OUTLINE] {
            assert!(program.contains("vertexShader"));
            assert!(program.contains("fragmentShader"));
        }
        assert!(METAL_OUTLINE.contains("discard_fragment"));
        assert!(METAL_OUTLINE.contains("coverage < 0.10"));
    }

    #[test]
    fn material_choice_matches_surface_role() {
        assert_eq!(kind_for(Surface::Mask), Kind::Mask);
        assert_eq!(kind_for(Surface::Outline), Kind::Outline);
        assert_eq!(kind_for(Surface::Premult), Kind::Premult);
    }
}
