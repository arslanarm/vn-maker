//! Draw a texture whose RGB is already multiplied by its alpha (a render
//! target drawn with the fixed alpha blending) using premultiplied blending.
//! Macroquad's default pipeline uses `SRC_ALPHA` for RGB, which multiplies the
//! premultiplied colour a second time and darkens soft edges/glows.

use std::cell::RefCell;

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

const FRAGMENT: &str = r#"#version 100
varying lowp vec4 color;
varying lowp vec2 uv;

uniform sampler2D Texture;

void main() {
    gl_FragColor = color * texture2D(Texture, uv);
}"#;

#[cfg(target_os = "macos")]
const METAL: &str = r#"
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

fragment float4 fragmentShader(RasterizerData in [[stage_in]], texture2d<float> tex [[texture(0)]], sampler texSmplr [[sampler(0)]])
{
    return in.color * tex.sample(texSmplr, in.uv);
}
"#;

thread_local! {
    static MATERIAL: RefCell<Option<Option<Material>>> = const { RefCell::new(None) };
    static ACTIVE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn make_material() -> Option<Material> {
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
    let shader = ShaderSource::Msl { program: METAL };
    #[cfg(not(target_os = "macos"))]
    let shader = ShaderSource::Glsl {
        vertex: VERTEX,
        fragment: FRAGMENT,
    };
    load_material(shader, params).ok()
}

/// Start a run of premultiplied meshes with one material switch. Safe to nest
/// only one level (callers must pair begin/end; not reentrant).
pub(crate) fn begin_premult() {
    ACTIVE.with(|active| {
        if active.get() {
            return;
        }
        MATERIAL.with(|cell| {
            let mut borrow = cell.borrow_mut();
            if borrow.is_none() {
                *borrow = Some(make_material());
            }
            if let Some(Some(material)) = borrow.as_ref() {
                gl_use_material(material);
                active.set(true);
            }
        });
    });
}

pub(crate) fn end_premult() {
    ACTIVE.with(|active| {
        if active.replace(false) {
            gl_use_default_material();
        }
    });
}

/// Draw a mesh whose texture carries premultiplied alpha.
pub(crate) fn draw_mesh_premultiplied(mesh: &Mesh) {
    if ACTIVE.with(|active| active.get()) {
        draw_mesh(mesh);
        return;
    }
    begin_premult();
    draw_mesh(mesh);
    end_premult();
}
