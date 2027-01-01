'use strict';
// Every detection setting Comskip has (commit 9d10ec8), with the value it uses when none is given.
// Left out: output, live TV, speed and timing settings, which this app depends on.
const KEYS = [
  ["Main Settings", "detect_method", 123],
  ["Main Settings", "max_brightness", 60],
  ["Main Settings", "test_brightness", 40],
  ["Main Settings", "max_avg_brightness", 19],
  ["Main Settings", "max_commercialbreak", 600],
  ["Main Settings", "min_commercialbreak", 20],
  ["Main Settings", "max_commercial_size", 120],
  ["Main Settings", "min_commercial_size", 4],
  ["Main Settings", "min_show_segment_length", 120],
  ["Main Settings", "max_volume", 500],
  ["Main Settings", "max_silence", 100],
  ["Main Settings", "non_uniformity", 500],
  ["Detailed Settings", "min_silence", 12],
  ["Detailed Settings", "remove_silent_segments", 0],
  ["Detailed Settings", "noise_level", 5],
  ["Detailed Settings", "validate_silence", 1],
  ["Detailed Settings", "validate_uniform", 1],
  ["Detailed Settings", "validate_scenechange", 1],
  ["Detailed Settings", "global_threshold", 1.05],
  ["Detailed Settings", "disable_heuristics", 0],
  ["Detailed Settings", "cut_on_ac_change", 1],
  ["Aspect Ratio", "ar_delta", 0.08],
  ["Aspect Ratio", "cut_on_ar_change", 1],
  ["Global Removes", "padding", 0],
  ["Global Removes", "remove_before", 0],
  ["Global Removes", "remove_after", 0],
  ["Global Removes", "added_recording", 14],
  ["Global Removes", "delete_show_after_last_commercial", 0],
  ["Global Removes", "delete_show_before_first_commercial", 0],
  ["Global Removes", "delete_show_before_or_after_current", 0],
  ["Global Removes", "delete_block_after_commercial", 0],
  ["Global Removes", "min_commercial_break_at_start_or_end", 39],
  ["Global Removes", "always_keep_first_seconds", 0],
  ["Global Removes", "always_keep_last_seconds", 0],
  ["USA Specific", "intelligent_brightness", 0],
  ["USA Specific", "black_percentile", 0.0076],
  ["USA Specific", "uniform_percentile", 0.003],
  ["USA Specific", "score_percentile", 0.71],
  ["Main Scoring", "length_strict_modifier", 3],
  ["Main Scoring", "length_nonstrict_modifier", 1.5],
  ["Main Scoring", "combined_length_strict_modifier", 2],
  ["Main Scoring", "combined_length_nonstrict_modifier", 1.25],
  ["Main Scoring", "ar_wrong_modifier", 2],
  ["Main Scoring", "ac_wrong_modifier", 1],
  ["Main Scoring", "excessive_length_modifier", 0.01],
  ["Main Scoring", "dark_block_modifier", 0.3],
  ["Main Scoring", "min_schange_modifier", 0.5],
  ["Main Scoring", "max_schange_modifier", 2],
  ["Main Scoring", "logo_present_modifier", 0.01],
  ["Main Scoring", "punish_no_logo", 1],
  ["Detailed Scoring", "punish", 0],
  ["Detailed Scoring", "reward", 0],
  ["Detailed Scoring", "punish_threshold", 1.3],
  ["Detailed Scoring", "punish_modifier", 2],
  ["Detailed Scoring", "reward_modifier", 0.5],
  ["Logo Finding", "border", 10],
  ["Logo Finding", "give_up_logo_search", 2000],
  ["Logo Finding", "delay_logo_search", 0],
  ["Logo Finding", "logo_max_percentage_of_screen", 0.12],
  ["Logo Finding", "ticker_tape", 0],
  ["Logo Finding", "ticker_tape_percentage", 0],
  ["Logo Finding", "top_ticker_tape", 0],
  ["Logo Finding", "top_ticker_tape_percentage", 0],
  ["Logo Finding", "ignore_side", 0],
  ["Logo Finding", "ignore_left_side", 0],
  ["Logo Finding", "ignore_right_side", 0],
  ["Logo Finding", "subtitles", 0],
  ["Logo Finding", "logo_at_bottom", 0],
  ["Logo Finding", "logo_at_side", 0],
  ["Logo Finding", "logo_threshold", 0.8],
  ["Logo Finding", "logo_percentage_threshold", 0.25],
  ["Logo Finding", "logo_filter", 0],
  ["Logo Finding", "aggressive_logo_rejection", 0],
  ["Logo Finding", "edge_level_threshold", 5],
  ["Logo Finding", "edge_radius", 2],
  ["Logo Finding", "edge_weight", 10],
  ["Logo Finding", "edge_step", 1],
  ["Logo Finding", "num_logo_buffers", 50],
  ["Logo Finding", "two_pass_logo", 1],
  ["Logo Interpretation", "connect_blocks_with_logo", 1],
  ["Logo Interpretation", "logo_percentile", 0.92],
  ["Logo Interpretation", "logo_fraction", 0.4],
  ["Logo Interpretation", "shrink_logo", 5],
  ["Logo Interpretation", "shrink_logo_tail", 0],
  ["Logo Interpretation", "before_logo", 0],
  ["Logo Interpretation", "after_logo", 0],
  ["Logo Interpretation", "where_logo", 0],
  ["Logo Interpretation", "min_black_frames_for_break", 1],
  ["Closed Captioning", "ccCheck", 0],
  ["Closed Captioning", "cc_commercial_type_modifier", 4],
  ["Closed Captioning", "cc_wrong_type_modifier", 2],
  ["Closed Captioning", "cc_correct_type_modifier", 0.75],
  ["Sage Workarounds", "sage_framenumber_bug", 0],
  ["Sage Workarounds", "sage_minute_bug", 0],
  ["Sage Workarounds", "enable_mencoder_pts", 0]
].map(([section, key, value]) => ({ section, key, value }));
const DEFAULTS = Object.fromEntries(KEYS.map(k => [k.key, k.value]));

// Keep only known settings with a usable number that differs from Comskip's own value.
function check(input) {
  const out = {};
  for (const [k, v] of Object.entries(input || {})) {
    if (!Object.hasOwn(DEFAULTS, k)) throw new Error(`Comskip has no setting called ${k}.`);
    const text = String(v).trim();
    if (text === '') continue;
    if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`${k} needs to be a number, 0 or more.`);
    if (Number(text) !== DEFAULTS[k]) out[k] = Number(text);
  }
  if (out.detect_method === 0) throw new Error('Choose at least one thing for Comskip to look for.');
  return out;
}

// Comskip takes the first place a name appears, even inside a longer name (ticker_tape in top_ticker_tape),
// so shorter names go first.
const ini = values => Object.entries(values).sort((a, b) => a[0].length - b[0].length).map(([k, v]) => `${k}=${v}\n`).join('');
module.exports = { KEYS, DEFAULTS, check, ini };
