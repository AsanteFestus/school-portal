'use strict';
// Curricula and the grading systems that belong to each. Bands are [lowest mark %, grade, meaning], ascending.
// Examining boards change boundaries from year to year and paper to paper, so these are the usual/indicative bands.
// The school can edit any scale afterwards in School Settings.
const band = (...x) => x;
const SYSTEMS = {
  nacca5: { label: 'NaCCA 5-level (HP / P / AP / D / B)', note: 'Ghana Standards-Based Curriculum proficiency levels.', bands: [band(0, 'B', 'Beginning'), band(40, 'D', 'Developing'), band(54, 'AP', 'Approaching Proficiency'), band(68, 'P', 'Proficient'), band(80, 'HP', 'Highly Proficient')] },
  nacca_num: { label: 'Ghana 1-9 (JHS / BECE style)', note: 'Grade 1 is best. Check the latest GES circular for your exam year.', bands: [band(0, '9', 'Fail'), band(35, '8', 'Pass'), band(40, '7', 'Pass'), band(45, '6', 'Credit'), band(50, '5', 'Credit'), band(55, '4', 'Credit'), band(60, '3', 'Good'), band(70, '2', 'Very Good'), band(80, '1', 'Excellent')] },
  waec: { label: 'WAEC WASSCE (A1 - F9)', note: 'Official WASSCE bands: A1 75-100 down to F9 0-39.', bands: [band(0, 'F9', 'Fail'), band(40, 'E8', 'Pass'), band(45, 'D7', 'Pass'), band(50, 'C6', 'Credit'), band(55, 'C5', 'Credit'), band(60, 'C4', 'Credit'), band(65, 'B3', 'Good'), band(70, 'B2', 'Very Good'), band(75, 'A1', 'Excellent')] },
  shs_school: { label: 'School-style A1 - F9 (A1 from 80)', note: 'The stricter in-school scale used by many SHS.', bands: [band(0, 'F9', 'Fail'), band(35, 'E8', 'Pass'), band(40, 'D7', 'Pass'), band(45, 'C6', 'Credit'), band(50, 'C5', 'Credit'), band(55, 'C4', 'Credit'), band(60, 'B3', 'Good'), band(70, 'B2', 'Very Good'), band(80, 'A1', 'Excellent')] },
  igcse_cam: { label: 'Cambridge IGCSE (A* - G, U)', note: 'Indicative percentage bands; Cambridge sets real boundaries per series.', bands: [band(0, 'U', 'Ungraded'), band(20, 'G', 'Pass'), band(30, 'F', 'Pass'), band(40, 'E', 'Pass'), band(50, 'D', 'Satisfactory'), band(60, 'C', 'Good'), band(70, 'B', 'Very Good'), band(80, 'A', 'Excellent'), band(90, 'A*', 'Outstanding')] },
  alevel: { label: 'A Level / AS (A* - E, U)', note: 'Used by Cambridge and Pearson Edexcel International A Level. Indicative bands.', bands: [band(0, 'U', 'Ungraded'), band(40, 'E', 'Pass'), band(50, 'D', 'Satisfactory'), band(60, 'C', 'Good'), band(70, 'B', 'Very Good'), band(80, 'A', 'Excellent'), band(90, 'A*', 'Outstanding')] },
  cam_checkpoint: { label: 'Cambridge Primary / Lower Secondary (stages)', note: 'Descriptive achievement bands for Checkpoint-style reporting.', bands: [band(0, 'WT', 'Working towards'), band(40, 'DV', 'Developing'), band(55, 'EX', 'Expected'), band(70, 'GR', 'Greater depth'), band(85, 'EO', 'Exceptional')] },
  edx_91: { label: 'Pearson Edexcel IGCSE / GCSE (9 - 1, U)', note: '9 is the top grade. Indicative bands; Edexcel sets real boundaries per series.', bands: [band(0, 'U', 'Ungraded'), band(10, '1', 'Pass'), band(20, '2', 'Pass'), band(30, '3', 'Pass'), band(40, '4', 'Standard pass'), band(50, '5', 'Strong pass'), band(60, '6', 'Good'), band(70, '7', 'Very Good'), band(80, '8', 'Excellent'), band(90, '9', 'Outstanding')] },
  ib7: { label: 'IB (7 - 1) for MYP / DP', note: '7 is the top grade. Indicative bands; IB sets real boundaries per subject.', bands: [band(0, '1', 'Very poor'), band(30, '2', 'Poor'), band(40, '3', 'Mediocre'), band(50, '4', 'Satisfactory'), band(60, '5', 'Good'), band(70, '6', 'Very good'), band(80, '7', 'Excellent')] },
  pyp: { label: 'IB PYP (descriptive)', note: 'Primary Years: no marks, descriptive levels.', bands: [band(0, 'BEG', 'Beginning'), band(40, 'DEV', 'Developing'), band(60, 'SEC', 'Secure'), band(80, 'MAS', 'Mastering')] },
  us_plus: { label: 'American A+ to F (with plus/minus)', note: 'Standard US letter grades.', bands: [band(0, 'F', 'Fail'), band(60, 'D-', 'Poor'), band(63, 'D', 'Poor'), band(67, 'D+', 'Poor'), band(70, 'C-', 'Fair'), band(73, 'C', 'Fair'), band(77, 'C+', 'Fair'), band(80, 'B-', 'Good'), band(83, 'B', 'Good'), band(87, 'B+', 'Good'), band(90, 'A-', 'Excellent'), band(93, 'A', 'Excellent'), band(97, 'A+', 'Outstanding')] },
  us_letter: { label: 'American A - F (simple)', note: 'A 90, B 80, C 70, D 60.', bands: [band(0, 'F', 'Fail'), band(60, 'D', 'Poor'), band(70, 'C', 'Average'), band(80, 'B', 'Good'), band(90, 'A', 'Excellent')] },
  uk_ks: { label: 'British KS1-3 (descriptive)', note: 'Working towards / Expected / Greater depth.', bands: [band(0, 'WTS', 'Working towards'), band(50, 'EXS', 'Expected standard'), band(75, 'GDS', 'Greater depth')] },
  nigeria: { label: 'Nigeria A - F', note: 'Common Nigerian school scale.', bands: [band(0, 'F', 'Fail'), band(40, 'E', 'Pass'), band(45, 'D', 'Pass'), band(50, 'C', 'Credit'), band(60, 'B', 'Good'), band(70, 'A', 'Excellent')] },
  uni4: { label: 'University 4.0 scale (A - F)', note: 'Typical Ghanaian university letter grades.', bands: [band(0, 'F', 'Fail'), band(50, 'D', 'Pass'), band(55, 'D+', 'Pass'), band(60, 'C', 'Good'), band(65, 'C+', 'Good'), band(70, 'B', 'Very Good'), band(75, 'B+', 'Very Good'), band(80, 'A', 'Excellent')] },
  generic_af: { label: 'Simple A - F', note: 'A 80, B 70, C 60, D 50, F below 50.', bands: [band(0, 'F', 'Fail'), band(50, 'D', 'Pass'), band(60, 'C', 'Good'), band(70, 'B', 'Very Good'), band(80, 'A', 'Excellent')] },
};
const CURRICULA = {
  '': { label: 'Not set', systems: ['generic_af', 'nacca5', 'waec'] },
  'Ghana Standards-Based Curriculum (NaCCA)': { label: 'Ghana Standards-Based Curriculum (NaCCA)', systems: ['nacca5', 'nacca_num', 'generic_af'] },
  'Ghana SHS (WAEC / WASSCE)': { label: 'Ghana SHS (WAEC / WASSCE)', systems: ['waec', 'shs_school', 'generic_af'] },
  'Cambridge Primary / IGCSE / A-Level': { label: 'Cambridge (Primary, IGCSE, AS / A Level)', systems: ['igcse_cam', 'alevel', 'cam_checkpoint', 'generic_af'] },
  'Pearson Edexcel (IGCSE / International A Level)': { label: 'Pearson Edexcel (IGCSE, International A Level)', systems: ['edx_91', 'igcse_cam', 'alevel', 'generic_af'] },
  'IB (International Baccalaureate)': { label: 'International Baccalaureate (PYP, MYP, DP)', systems: ['ib7', 'pyp', 'generic_af'] },
  'American (US) Curriculum': { label: 'American (US) Curriculum', systems: ['us_plus', 'us_letter', 'generic_af'] },
  'British National Curriculum': { label: 'British National Curriculum (England)', systems: ['uk_ks', 'edx_91', 'alevel', 'generic_af'] },
  'Nigerian (WAEC / NECO)': { label: 'Nigerian (WAEC / NECO)', systems: ['waec', 'nigeria', 'generic_af'] },
  'University / Tertiary': { label: 'University / Tertiary', systems: ['uni4', 'generic_af'] },
  'Other': { label: 'Other / my own', systems: ['generic_af', 'nacca5', 'waec', 'igcse_cam', 'us_letter'] },
};
// older saved curriculum names still map to a list
const ALIAS = { 'WAEC / WASSCE': 'Ghana SHS (WAEC / WASSCE)' };
const catalog = () => Object.entries(CURRICULA).map(([k, v]) => ({ key: k, label: v.label, systems: v.systems.map((id) => ({ id, label: SYSTEMS[id].label, note: SYSTEMS[id].note, bands: SYSTEMS[id].bands })) }));
module.exports = { SYSTEMS, CURRICULA, ALIAS, catalog };
