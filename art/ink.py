"""Fountain pen ink, from the figure pipeline of aoyun2/berkeley (scripts/ink_figures.py): the edge of a line wanders, bleeds
into the paper and pools where there is a lot of ink."""
import cv2
import numpy as np
from scipy import ndimage

PX_PER_PT = 600 / 72

STYLE_B = {
    "warp_macro_pt": 0.28,
    "warp_micro_pt": 0.07,
    "nib_var_pt": 0.065,
    "amp_med_pt": 0.045,
    "amp_fine_pt": 0.055,
    "edge_soft_pt": 0.080,
    "pool_spread_pt": 0.038,
    "rim_boost": 0.20,
    "corner_boost": 0.12,
    "tooth_amp": 0.06,
}


def smooth_noise(shape, sigma_pt: float, rng: np.random.Generator, scale: float = 1) -> np.ndarray:
    raw = rng.standard_normal(shape, dtype=np.float32)
    sigma_px = max(0.5, sigma_pt * PX_PER_PT * scale)
    sm = ndimage.gaussian_filter(raw, sigma=sigma_px, mode="reflect")
    std = float(np.std(sm))
    if std > 1e-6:
        sm /= std
    return sm


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def make_warp_maps(h: int, w: int, macro_pt: float, micro_pt: float, seed: int, scale: float = 1):
    rng = np.random.default_rng(seed)
    dx = (
        macro_pt * PX_PER_PT * scale * smooth_noise((h, w), 14.0, rng, scale)
        + micro_pt * PX_PER_PT * scale * smooth_noise((h, w), 4.2, rng, scale)
    ).astype(np.float32)
    dy = (
        macro_pt * PX_PER_PT * scale * smooth_noise((h, w), 14.0, rng, scale)
        + micro_pt * PX_PER_PT * scale * smooth_noise((h, w), 4.2, rng, scale)
    ).astype(np.float32)
    dx -= float(np.mean(dx))
    dy -= float(np.mean(dy))
    grid_x, grid_y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    return (grid_x + dx).astype(np.float32), (grid_y + dy).astype(np.float32)


def process_ink_layer(norm_cov: np.ndarray, tonal_weight: np.ndarray, params: dict, seed: int, scale: float = 1) -> np.ndarray:
    h, w = norm_cov.shape
    rng = np.random.default_rng(seed)

    core = norm_cov >= 0.50
    dist_in = ndimage.distance_transform_edt(core).astype(np.float32)
    dist_out = ndimage.distance_transform_edt(~core).astype(np.float32)
    sdf_px = np.where(core, dist_in - 0.5 + (norm_cov - 0.5), -(dist_out - 0.5 + (0.5 - norm_cov)))
    sdf_pt = sdf_px / (PX_PER_PT * scale)

    n_nib = smooth_noise((h, w), 7.5, rng, scale)
    n_med = smooth_noise((h, w), 0.78, rng, scale)
    n_fine = smooth_noise((h, w), 0.24, rng, scale)
    n_tooth = smooth_noise((h, w), 0.42, rng, scale)

    mass = ndimage.gaussian_filter(norm_cov, sigma=1.6 * PX_PER_PT * scale, mode="constant", cval=0.0)
    pool_val = smoothstep(0.16, 0.42, mass)

    # Asymmetric capillary wicking outward along paper fibers + solid centerline guard
    n_med_asym = np.where(n_med >= 0, n_med * 1.15, n_med * 0.45)
    n_fine_asym = np.where(n_fine >= 0, n_fine * 1.25, n_fine * 0.35)
    nib_delta = np.where(
        n_nib >= 0,
        params["nib_var_pt"] * n_nib,
        np.maximum(params["nib_var_pt"] * n_nib, -0.35 * np.maximum(sdf_pt, 0.05)),
    )

    sdf_eff = (
        sdf_pt
        + nib_delta
        + params["amp_med_pt"] * n_med_asym
        + params["amp_fine_pt"] * n_fine_asym
        + params["pool_spread_pt"] * pool_val
    )
    sdf_eff = np.where(sdf_pt > 0.08, np.maximum(sdf_eff, params["edge_soft_pt"] * 0.85), sdf_eff)

    ink_alpha = smoothstep(-params["edge_soft_pt"], params["edge_soft_pt"], sdf_eff)
    rim = np.exp(-(((sdf_eff - 0.08) / 0.11) ** 2)) * ink_alpha
    tooth = 1.0 - params["tooth_amp"] * (0.5 + 0.5 * n_tooth)
    density = tonal_weight * ink_alpha * np.clip(
        tooth + params["rim_boost"] * rim + params["corner_boost"] * pool_val,
        0.0,
        1.12,
    )
    return density.astype(np.float32)


def ink(cover: np.ndarray, seed: int, warp: float = 1, scale: float = 1) -> np.ndarray:
    """Takes how much of each pixel a clean drawing covers, from 0 to 1, and returns how much ink is there. `scale` is how many times larger than usual it is drawn."""
    h, w = cover.shape
    x, y = make_warp_maps(h, w, STYLE_B["warp_macro_pt"] * warp, STYLE_B["warp_micro_pt"] * warp, seed, scale)
    cover = cv2.remap(cover.astype(np.float32), x, y, interpolation=cv2.INTER_LINEAR, borderValue=0)
    return np.clip(process_ink_layer(cover, np.ones_like(cover), STYLE_B, seed + 7, scale), 0, 1)
