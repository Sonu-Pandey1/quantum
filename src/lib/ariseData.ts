import type { HunterGrade } from './progression';

export type MuscleGroup = 'All' | 'Chest' | 'Back' | 'Shoulders' | 'Biceps' | 'Triceps' | 'Legs' | 'Abs' | 'Excluded';

export interface AriseExercise {
  id: string;
  name: string;
  muscleGroup: Exclude<MuscleGroup, 'All' | 'Excluded'>;
  subTargets: string;
  equipment: 'gym' | 'home' | 'band';
  defaultSets: number;
  defaultReps: number;
  cue: string;
}

export interface AriseBodyProfile {
  name: string;
  gender: 'Male' | 'Female';
  age: number;
  heightCm: number;
  weightKg: number;
  targetWeightKg: number;
  goal: 'Lose Fat' | 'Build Muscle' | 'Recomp' | 'Maintain';
  fitnessLevel: 'Beginner' | 'Intermediate' | 'Advanced';
  activityLevel: 'Sedentary' | 'Lightly Active' | 'Moderately Active' | 'Very Active';
  equipment: 'Full gym' | 'Home / Dumbbells' | 'Bodyweight Only';
  workoutFrequency: number;
}

export const DEFAULT_ARISE_PROFILE: AriseBodyProfile = {
  name: 'Hunter',
  gender: 'Male',
  age: 26,
  heightCm: 178,
  weightKg: 78,
  targetWeightKg: 72,
  goal: 'Build Muscle',
  fitnessLevel: 'Intermediate',
  activityLevel: 'Moderately Active',
  equipment: 'Full gym',
  workoutFrequency: 5,
};

// Directly curated from the user's Arise Exercise Library screenshots
export const ARISE_EXERCISES: AriseExercise[] = [
  // ── Chest
  { id: 'bench-press', name: 'Bench Press', muscleGroup: 'Chest', subTargets: 'Lower Chest, Upper Chest', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Retract shoulder blades, lower bar to mid-chest under control.' },
  { id: 'dumbbell-bench', name: 'Dumbbell Bench', muscleGroup: 'Chest', subTargets: 'Lower Chest, Upper Chest', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Keep elbows ~45 deg, full stretch at bottom.' },
  { id: 'dumbbell-fly', name: 'Dumbbell Fly', muscleGroup: 'Chest', subTargets: 'Lower Chest, Upper Chest', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Soft elbow bend, open chest wide, squeeze at top.' },
  { id: 'chest-press-machine', name: 'Chest Press Machine', muscleGroup: 'Chest', subTargets: 'Upper Chest', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Keep shoulders down against pad; explode smoothly.' },
  { id: 'chest-fly-machine', name: 'Chest Fly Machine', muscleGroup: 'Chest', subTargets: 'Lower Chest, Upper Chest', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Lead with elbows together for peak chest contraction.' },
  { id: 'cable-chest-press', name: 'Cable Chest Press', muscleGroup: 'Chest', subTargets: 'Lower Chest, Upper Chest', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Brace core in staggered stance; constant cable tension.' },
  { id: 'push-up', name: 'Push Up', muscleGroup: 'Chest', subTargets: 'Lower Chest, Upper Chest', equipment: 'home', defaultSets: 3, defaultReps: 15, cue: 'Rigid plank line from head to heels, chest brushes floor.' },
  { id: 'decline-push-up', name: 'Decline Push Up', muscleGroup: 'Chest', subTargets: 'Upper Chest', equipment: 'home', defaultSets: 3, defaultReps: 12, cue: 'Feet elevated on bench; shift load to upper pecs.' },
  { id: 'cobra-push-up', name: 'Cobra Push Up', muscleGroup: 'Chest', subTargets: 'Lower Chest, Triceps', equipment: 'home', defaultSets: 3, defaultReps: 12, cue: 'Stay controlled on triceps/lower pec drive.' },
  { id: 'clap-push-up', name: 'Clap Push Up', muscleGroup: 'Chest', subTargets: 'Lower Chest, Upper Chest', equipment: 'home', defaultSets: 3, defaultReps: 8, cue: 'Explosive plyometric push; absorb softly on hands.' },
  { id: 'band-chest-press', name: 'Band Chest Press', muscleGroup: 'Chest', subTargets: 'Lower Chest, Upper Chest', equipment: 'band', defaultSets: 3, defaultReps: 15, cue: 'Anchor band behind back and press smoothly.' },

  // ── Back
  { id: 'lat-pulldown', name: 'Lat Pulldown', muscleGroup: 'Back', subTargets: 'Lats', equipment: 'gym', defaultSets: 3, defaultReps: 8, cue: 'Pull elbows down toward ribs, slight lean back.' },
  { id: 'dumbbell-row', name: 'Dumbbell Row', muscleGroup: 'Back', subTargets: 'Lats, Mid Back', equipment: 'gym', defaultSets: 3, defaultReps: 8, cue: 'Drive dumbbell toward hip pocket; flat back.' },
  { id: 't-bar-row', name: 'T-Bar Row Machine', muscleGroup: 'Back', subTargets: 'Back, Rear Shoulder', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Squeeze shoulder blades hard at top for 1s.' },
  { id: 'cable-upright-row', name: 'Cable Upright Row', muscleGroup: 'Back', subTargets: 'Side Shoulder, Upper Back', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Lead elbows out cleanly to upper-chest height.' },
  { id: 'cable-shrug', name: 'Cable Shrug', muscleGroup: 'Back', subTargets: 'Upper Back', equipment: 'gym', defaultSets: 3, defaultReps: 15, cue: 'Elevate traps straight up without rolling shoulders.' },
  { id: 'chair-pull-up', name: 'Chair Pull Up', muscleGroup: 'Back', subTargets: 'Lats', equipment: 'home', defaultSets: 3, defaultReps: 10, cue: 'Pull chest toward bar with legs light for assistance.' },
  { id: 'close-grip-band-row', name: 'Close Grip Band Row', muscleGroup: 'Back', subTargets: 'Lats', equipment: 'band', defaultSets: 3, defaultReps: 15, cue: 'Elbows graze ribs; pause on full contraction.' },
  { id: 'inverted-row', name: 'Inverted Row', muscleGroup: 'Back', subTargets: 'Lats, Back Shoulder', equipment: 'home', defaultSets: 3, defaultReps: 12, cue: 'Body straight as a board, chest touches bar.' },

  // ── Shoulders
  { id: 'db-shoulder-press', name: 'Dumbbell Shoulder Press', muscleGroup: 'Shoulders', subTargets: 'Front Shoulder', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Stack forearms vertical under dumbbells; avoid excess arch.' },
  { id: 'front-raise', name: 'Front Raise', muscleGroup: 'Shoulders', subTargets: 'Front Shoulder', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Raise smoothly to eye level, lower slowly in 2s.' },
  { id: 'seated-lateral-raise', name: 'Seated Lateral Raise', muscleGroup: 'Shoulders', subTargets: 'Side Shoulder', equipment: 'gym', defaultSets: 3, defaultReps: 15, cue: 'Lead with pinkies/elbows out; keep traps relaxed.' },
  { id: 'seated-rear-lateral', name: 'Seated Rear Lateral Raise', muscleGroup: 'Shoulders', subTargets: 'Rear Shoulder', equipment: 'gym', defaultSets: 3, defaultReps: 15, cue: 'Hinge chest over knees and sweep arms out wide.' },
  { id: 'shoulder-press-machine', name: 'Shoulder Press Machine', muscleGroup: 'Shoulders', subTargets: 'Front Shoulder', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Full smooth range without locking out elbows.' },
  { id: 'kettlebell-halo', name: 'Kettlebell Halo', muscleGroup: 'Shoulders', subTargets: 'Front Shoulder, Mobility', equipment: 'home', defaultSets: 3, defaultReps: 12, cue: 'Tight ribs, slow clean circles around head.' },

  // ── Biceps
  { id: 'barbell-curl', name: 'Barbell Curl', muscleGroup: 'Biceps', subTargets: 'Short Head, Long Head', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Elbows pinned to sides, zero lower-back swing.' },
  { id: 'hammer-curl', name: 'Hammer Curl', muscleGroup: 'Biceps', subTargets: 'Brachialis, Forearms', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Neutral thumb-up grip, controlled negative.' },

  // ── Triceps
  { id: 'cable-push-down', name: 'Cable Push Down', muscleGroup: 'Triceps', subTargets: 'Outer Tricep', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Elbows locked at ribs; spread rope/bar at bottom.' },
  { id: 'overhead-rope-ext', name: 'Leaning Overhead Rope Tricep Extension', muscleGroup: 'Triceps', subTargets: 'Lower & Upper Tricep', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Full overhead tricep stretch behind head.' },
  { id: 'lying-db-tricep', name: 'Lying Dumbbell Tricep Extension', muscleGroup: 'Triceps', subTargets: 'Lower & Outer Tricep', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Hinge only at elbows beside temples.' },
  { id: 'bench-dip', name: 'Bench Dip', muscleGroup: 'Triceps', subTargets: 'Outer Tricep', equipment: 'home', defaultSets: 3, defaultReps: 15, cue: 'Drop hips straight down beside bench.' },
  { id: 'band-overhead-tricep', name: 'Band Overhead Tricep Extension', muscleGroup: 'Triceps', subTargets: 'Lower & Upper Tricep', equipment: 'band', defaultSets: 3, defaultReps: 15, cue: 'Keep upper arms vertical close to ears.' },

  // ── Legs
  { id: 'single-leg-box-squat', name: 'Single Leg Box Squat', muscleGroup: 'Legs', subTargets: 'Glutes, Quads', equipment: 'home', defaultSets: 3, defaultReps: 10, cue: 'Sit slowly back to bench/box without collapsing knee inward.' },
  { id: 'single-leg-db-dl', name: 'Single Leg Dumbbell Deadlift', muscleGroup: 'Legs', subTargets: 'Glutes, Hamstrings, Lower Back', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Hinge square hips back; slight soft bend in standing knee.' },
  { id: 'seated-leg-curl', name: 'Seated Leg Curl Machine', muscleGroup: 'Legs', subTargets: 'Hamstrings', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Control the return eccentric for 2 seconds.' },
  { id: 'reverse-hyper', name: 'Reverse Hyper', muscleGroup: 'Legs', subTargets: 'Glutes, Hamstrings', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Squeeze glutes cleanly at horizontal extension.' },
  { id: 'narrow-squat', name: 'Narrow Squat', muscleGroup: 'Legs', subTargets: 'Glutes, Quads', equipment: 'home', defaultSets: 3, defaultReps: 15, cue: 'Heels rooted, upright torso, knees track over toes.' },
  { id: 'recumbent-bike', name: 'Recumbent Bike Conditioning', muscleGroup: 'Legs', subTargets: 'Quads, Cardio', equipment: 'gym', defaultSets: 1, defaultReps: 15, cue: 'Steady Zone 2 / Sprint intervals (15 mins).' },

  // ── Abs
  { id: 'hanging-knee-tuck', name: 'Hanging Knee Tuck', muscleGroup: 'Abs', subTargets: 'Lower Abs', equipment: 'gym', defaultSets: 3, defaultReps: 12, cue: 'Curl pelvis up, avoid swinging body.' },
  { id: 'hanging-leg-raise', name: 'Hanging Straight Leg Raise', muscleGroup: 'Abs', subTargets: 'Lower Abs', equipment: 'gym', defaultSets: 3, defaultReps: 10, cue: 'Pause at parallel; slow descent.' },
  { id: 'rope-crunch', name: 'Rope Crunch', muscleGroup: 'Abs', subTargets: 'Upper Abs', equipment: 'gym', defaultSets: 3, defaultReps: 15, cue: 'Round thoracic spine toward knees using abs, not hip flexors.' },
  { id: 'plank', name: 'Plank', muscleGroup: 'Abs', subTargets: 'Lower Abs, Upper Abs', equipment: 'home', defaultSets: 3, defaultReps: 45, cue: '45s hold — glutes squeezed, ribs braced.' },
  { id: 'reverse-crunch', name: 'Reverse Crunch', muscleGroup: 'Abs', subTargets: 'Lower Abs', equipment: 'home', defaultSets: 3, defaultReps: 15, cue: 'Peel lower hips off floor smoothly.' },
  { id: 'wipers', name: 'Floor Wipers', muscleGroup: 'Abs', subTargets: 'Obliques', equipment: 'home', defaultSets: 3, defaultReps: 14, cue: 'Keep upper back anchored as legs sweep side to side.' },
];

export interface AriseProgramTemplate {
  id: string;
  rank: HunterGrade;
  name: string;
  splitDesc: string;
  exerciseIds: string[];
}

// Progressive Hunter Rank Training Splits (E-Rank -> S-Rank)
export const ARISE_PROGRAMS: AriseProgramTemplate[] = [
  { id: 'e-pull', rank: 'E', name: 'Pull Strength Foundation', splitDesc: 'Lat Pulldown, Dumbbell Row, Barbell Curl, Hammer Curl', exerciseIds: ['lat-pulldown', 'dumbbell-row', 'barbell-curl', 'hammer-curl'] },
  { id: 'd-push', rank: 'D', name: 'Push Power Foundation', splitDesc: 'Bench Press, Dumbbell Shoulder Press, Seated Lateral Raise, Cable Push Down', exerciseIds: ['bench-press', 'db-shoulder-press', 'seated-lateral-raise', 'cable-push-down'] },
  { id: 'c-legs', rank: 'C', name: 'Lower Body Awakening', splitDesc: 'Single Leg Box Squat, Single Leg DB Deadlift, Seated Leg Curl, Hanging Knee Tuck', exerciseIds: ['single-leg-box-squat', 'single-leg-db-dl', 'seated-leg-curl', 'hanging-knee-tuck'] },
  { id: 'b-upper', rank: 'B', name: 'Iron Upper Hypertrophy', splitDesc: 'Dumbbell Bench, T-Bar Row, Seated Rear Lateral Raise, Rope Crunch', exerciseIds: ['dumbbell-bench', 't-bar-row', 'seated-rear-lateral', 'rope-crunch'] },
  { id: 'a-full', rank: 'A', name: 'Double Dungeon Full-Body', splitDesc: 'Bench Press, Lat Pulldown, Dumbbell Shoulder Press, Hammer Curl, Plank', exerciseIds: ['bench-press', 'lat-pulldown', 'db-shoulder-press', 'hammer-curl', 'plank'] },
  { id: 's-adaptive', rank: 'S', name: 'Adaptive Fighter Physique', splitDesc: 'Push Up / Bench, Chair Pull Up, Single Leg Squat, Hanging Leg Raise, Reverse Hyper', exerciseIds: ['bench-press', 'inverted-row', 'single-leg-db-dl', 'hanging-leg-raise', 'reverse-hyper'] },
];

export interface AriseDailyQuest {
  questTitle: string;
  subtitle: string;
  dayNumber: number;
  exercises: {
    id: string;
    name: string;
    sets: number;
    repsPerSet: number;
    totalTargetReps: number;
    cue: string;
    subTargets: string;
  }[];
  estimatedMinutes: number;
  restSeconds: number;
  baseXp: number;
}

export function buildAriseDailyQuest(
  profile: AriseBodyProfile,
  hunterLevel: number,
  isRelaxMode: boolean,
  dayIndex: number,
  excludedIds: string[] = []
): AriseDailyQuest {
  const splitIdx = dayIndex % ARISE_PROGRAMS.length;
  const tpl = ARISE_PROGRAMS[splitIdx];

  // Equipment filter: if home/bodyweight only, substitute gym exercises cleanly
  const isHomeOnly = profile.equipment !== 'Full gym';
  const excludedSet = new Set(excludedIds);

  const levelBoostSets = hunterLevel >= 25 ? 1 : 0;
  const setCount = isRelaxMode ? 2 : 3 + levelBoostSets;

  const chosenExercises = tpl.exerciseIds
    .map(id => ARISE_EXERCISES.find(ex => ex.id === id))
    .filter((ex): ex is AriseExercise => Boolean(ex && !excludedSet.has(ex.id)))
    .map(ex => {
      if (isHomeOnly && ex.equipment === 'gym') {
        const homeAlt = ARISE_EXERCISES.find(
          alt => alt.muscleGroup === ex.muscleGroup && alt.equipment !== 'gym' && !excludedSet.has(alt.id)
        );
        return homeAlt || ex;
      }
      return ex;
    });

  // Fallback if all exercises excluded
  const finalList = chosenExercises.length > 0
    ? chosenExercises
    : ARISE_EXERCISES.filter(e => !excludedSet.has(e.id)).slice(0, 4);

  return {
    questTitle: isRelaxMode ? `${tpl.name} (Survival Floor)` : tpl.name,
    subtitle: isRelaxMode
      ? 'Relax Mode active — reduced 2-set floor to protect recovery & streak'
      : `Day ${dayIndex + 1} Quest · Scales with Level ${hunterLevel}`,
    dayNumber: dayIndex + 1,
    exercises: finalList.map(ex => {
      const reps = isRelaxMode ? Math.max(6, Math.round(ex.defaultReps * 0.7)) : ex.defaultReps;
      return {
        id: ex.id,
        name: ex.name,
        sets: setCount,
        repsPerSet: reps,
        totalTargetReps: setCount * reps,
        cue: ex.cue,
        subTargets: ex.subTargets,
      };
    }),
    estimatedMinutes: isRelaxMode ? 25 : 45 + (levelBoostSets * 10),
    restSeconds: 90,
    baseXp: isRelaxMode ? 35 : 55,
  };
}

export interface NutritionTargets {
  bmi: number;
  bmiCategory: 'Underweight' | 'Normal' | 'Overweight' | 'Obese';
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterLiters: number;
  waterCups: number;
  workoutMins: number;
  restMinutes: number;
}

export function calculateNutritionTargets(profile: AriseBodyProfile): NutritionTargets {
  const w = Math.max(35, Number(profile.weightKg) || 75);
  const h = Math.max(120, Number(profile.heightCm) || 175);
  const age = Math.max(14, Number(profile.age) || 26);

  const bmi = Number((w / Math.pow(h / 100, 2)).toFixed(1));
  const bmiCategory: NutritionTargets['bmiCategory'] =
    bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal' : bmi < 30 ? 'Overweight' : 'Obese';

  // Mifflin-St Jeor BMR
  const bmr = (10 * w) + (6.25 * h) - (5 * age) + (profile.gender === 'Female' ? -161 : 5);
  const actMap: Record<AriseBodyProfile['activityLevel'], number> = {
    'Sedentary': 1.2,
    'Lightly Active': 1.375,
    'Moderately Active': 1.55,
    'Very Active': 1.725,
  };
  const tdee = bmr * (actMap[profile.activityLevel] || 1.55);

  let calories = Math.round(tdee);
  if (profile.goal === 'Lose Fat') calories = Math.round(tdee - 450);
  else if (profile.goal === 'Build Muscle') calories = Math.round(tdee + 250);
  else if (profile.goal === 'Recomp') calories = Math.round(tdee - 150);

  calories = Math.max(1400, calories);

  // Target protein anchored toward lean/goal weight (~2.0g per kg of target weight)
  const refWeight = Math.min(w, Number(profile.targetWeightKg) || w);
  const proteinG = Math.round(Math.max(100, Math.min(240, refWeight * 2.1)));
  const fatG = Math.round(Math.max(45, (calories * 0.25) / 9));
  const carbsG = Math.round(Math.max(80, (calories - (proteinG * 4) - (fatG * 9)) / 4));

  const waterLiters = Number(Math.max(2.5, w * 0.036).toFixed(1));
  const waterCups = Number((waterLiters / 0.25).toFixed(1));

  return {
    bmi,
    bmiCategory,
    calories,
    proteinG,
    carbsG,
    fatG,
    waterLiters,
    waterCups,
    workoutMins: 50,
    restMinutes: 1.5,
  };
}

export interface MealTemplateSlot {
  id: string;
  slot: string;
  time: string;
  proteinFocus: string;
  suggestion: string;
}

export const ARISE_MEAL_SLOTS: MealTemplateSlot[] = [
  { id: 'meal-breakfast', slot: 'Morning Fuel', time: '07:45 AM', proteinFocus: '35-45g Protein', suggestion: 'Eggs / Paneer Bhurji / Whey Oats + Banana + Almonds' },
  { id: 'meal-lunch', slot: 'Midday Plate', time: '01:00 PM', proteinFocus: '45-55g Protein', suggestion: 'Chicken / Soya / Dal-Paneer + Rice/Roti + Curd & Salad' },
  { id: 'meal-pre', slot: 'Pre-Workout', time: '05:00 PM', proteinFocus: 'Light Carbs + Hydration', suggestion: 'Black Coffee / Banana / Toast + 500ml Electrolytes' },
  { id: 'meal-post', slot: 'Post-Workout', time: '06:45 PM', proteinFocus: '30-40g Fast Protein', suggestion: 'Whey Isolate / 4 Egg Whites / Roasted Chana + Fruit' },
  { id: 'meal-dinner', slot: 'Recovery Dinner', time: '08:30 PM', proteinFocus: '40g Protein · Light Carbs', suggestion: 'Grilled Fish/Tofu/Paneer + Sautéed Veggies + Clear Soup' },
];
