import type { HunterGrade } from './progression';

export type MuscleGroup = 'All' | 'Chest' | 'Back' | 'Shoulders' | 'Biceps' | 'Triceps' | 'Legs' | 'Abs' | 'Forearms' | 'Excluded';
export type DietPreference = 'veg' | 'eggetarian' | 'non-veg';

export interface AriseExercise {
  id: string;
  name: string;
  muscleGroup: Exclude<MuscleGroup, 'All' | 'Excluded'>;
  subTargets: string;
  equipment: 'gym' | 'home' | 'band';
  defaultSets: number;
  defaultReps: number;
  cue?: string;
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
  dietPreference: DietPreference;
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
  dietPreference: 'non-veg',
};

type RawEx = [string, Exclude<MuscleGroup, 'All' | 'Excluded'>, string, 'gym' | 'home' | 'band', number, number, string?];

const exList: RawEx[] = [
  // ── Chest (34)
  ['Assisted Dip', 'Chest', 'Lower Chest, Outer Tricep', 'gym', 3, 10, 'Lean slightly forward to shift load onto lower pecs.'],
  ['Band Chest Fly', 'Chest', 'Lower Chest, Upper Chest', 'band', 3, 15],
  ['Band Chest Press', 'Chest', 'Lower Chest, Upper Chest', 'band', 3, 15],
  ['Bench Press', 'Chest', 'Lower Chest, Upper Chest', 'gym', 3, 10, 'Retract shoulder blades, lower bar smoothly to mid-chest.'],
  ['Cable Chest Press', 'Chest', 'Lower Chest, Upper Chest', 'gym', 3, 12],
  ['Cable Lying Chest Fly', 'Chest', 'Lower Chest, Upper Chest', 'gym', 3, 12],
  ['Chest Fly Machine', 'Chest', 'Lower Chest, Upper Chest', 'gym', 3, 12],
  ['Chest Press Machine', 'Chest', 'Upper Chest', 'gym', 3, 10],
  ['Clap Push Up', 'Chest', 'Lower Chest, Upper Chest', 'home', 3, 8],
  ['Close Grip Dumbbell Bench Press', 'Chest', 'Outer Tricep, Upper Chest', 'gym', 3, 10],
  ['Cobra Push Up', 'Chest', 'Lower Chest, Triceps', 'home', 3, 12],
  ['Decline Barbell Bench Press', 'Chest', 'Lower Chest', 'gym', 3, 10],
  ['Decline Dumbbell Bench Press', 'Chest', 'Lower Chest', 'gym', 3, 10],
  ['Decline Dumbbell Chest Fly', 'Chest', 'Lower Chest', 'gym', 3, 12],
  ['Decline Push Up', 'Chest', 'Upper Chest', 'home', 3, 12],
  ['Dumbbell Bench', 'Chest', 'Lower Chest, Upper Chest', 'gym', 3, 10],
  ['Dumbbell Fly', 'Chest', 'Lower Chest, Upper Chest', 'gym', 3, 12],
  ['EZ Bar Bench Press', 'Chest', 'Outer Tricep, Upper Chest', 'gym', 3, 10],
  ['High Band Chest Press', 'Chest', 'Lower Chest', 'band', 3, 15],
  ['High Cable Chest Fly', 'Chest', 'Lower Chest', 'gym', 3, 12],
  ['Incline Bench', 'Chest', 'Upper Chest', 'gym', 3, 10],
  ['Incline Chest Press Machine', 'Chest', 'Upper Chest', 'gym', 3, 10],
  ['Incline Dumbbell Fly', 'Chest', 'Upper Chest', 'gym', 3, 12],
  ['Incline Dumbbell Press', 'Chest', 'Upper Chest', 'gym', 3, 10],
  ['Kneeling Cobra Push Up', 'Chest', 'Lower Chest, Upper Chest', 'home', 3, 12],
  ['Kneeling Decline Push Up', 'Chest', 'Upper Chest', 'home', 3, 12],
  ['Medium Cable Chest Fly', 'Chest', 'Lower Chest', 'gym', 3, 12],
  ['One Arm Band Cross Body Chest Press', 'Chest', 'Lower Chest, Upper Chest', 'band', 3, 12],
  ['One Arm Cable Chest Fly', 'Chest', 'Lower Chest', 'gym', 3, 12],
  ['Push Up', 'Chest', 'Lower Chest, Upper Chest', 'home', 3, 15, 'Keep ribs braced and body in one rigid line.'],
  ['Renegade Row', 'Chest', 'Lats, Lower Chest, Upper Chest', 'gym', 3, 10],
  ['Shoulder Tap Push Up', 'Chest', 'Lower Chest, Upper Chest', 'home', 3, 12],
  ['Smith Machine Bench Press', 'Chest', 'Lower Chest, Upper Chest', 'gym', 3, 10],
  ['Smith Machine Incline Bench Press', 'Chest', 'Upper Chest', 'gym', 3, 10],
  ['Wide Grip Barbell Bench Press', 'Chest', 'Lower Chest, Upper Chest', 'gym', 3, 10],

  // ── Back (44)
  ['Around The World Superman Hold', 'Back', 'Lower Back', 'home', 3, 12],
  ['Assisted Pull Up', 'Back', 'Lats', 'gym', 3, 10],
  ['Back Extension Machine', 'Back', 'Lower Back', 'gym', 3, 12],
  ['Band High Row', 'Back', 'Lats', 'band', 3, 15],
  ['Band Lat Pulldown', 'Back', 'Lats', 'band', 3, 15],
  ['Band Reverse Fly', 'Back', 'Back Shoulder, Upper Back', 'band', 3, 15],
  ['Bent Over Row', 'Back', 'Lats', 'gym', 3, 10],
  ['Cable Crossover Reverse Fly', 'Back', 'Back Shoulder, Upper Back', 'gym', 3, 12],
  ['Cable Crossover Row', 'Back', 'Back Shoulder, Lats, Upper Back', 'gym', 3, 12],
  ['Cable Row', 'Back', 'Lats', 'gym', 3, 12],
  ['Cable Row With Lat Bar', 'Back', 'Lats', 'gym', 3, 12],
  ['Cable Shrug', 'Back', 'Upper Back', 'gym', 3, 15],
  ['Cable Upright Row', 'Back', 'Side Shoulder, Upper Back', 'gym', 3, 12],
  ['Chair Pull Up', 'Back', 'Lats', 'home', 3, 10],
  ['Close Grip Band High Row', 'Back', 'Lats', 'band', 3, 15],
  ['Close Grip Band Row', 'Back', 'Lats', 'band', 3, 15],
  ['Decline Barbell Pullover', 'Back', 'Lats, Lower Chest', 'gym', 3, 10],
  ['Dumbbell High Shrug', 'Back', 'Upper Back', 'gym', 3, 15],
  ['Dumbbell Pullover', 'Back', 'Lats', 'gym', 3, 12],
  ['Dumbbell Romanian Deadlift', 'Back', 'Hamstrings, Lower Back', 'gym', 3, 10],
  ['Dumbbell Row', 'Back', 'Lats', 'gym', 3, 8, 'Drive dumbbell to hip pocket with flat spine.'],
  ['Dumbbell Stiff Legged Deadlift', 'Back', 'Hamstrings, Lower Back', 'gym', 3, 10],
  ['Dumbbell Sumo Deadlift', 'Back', 'Glutes, Lower Back', 'gym', 3, 10],
  ['EZ Bar Pullover', 'Back', 'Lats', 'gym', 3, 12],
  ['EZ Bar Upright Row', 'Back', 'Side Shoulder, Upper Back', 'gym', 3, 12],
  ['High Row Machine', 'Back', 'Lats', 'gym', 3, 10],
  ['Incline Barbell Row', 'Back', 'Back Shoulder, Upper Back', 'gym', 3, 10],
  ['Inverted Row', 'Back', 'Lats, Back Shoulder', 'home', 3, 12],
  ['Lat Pulldown', 'Back', 'Lats', 'gym', 3, 8, 'Pull bar cleanly to upper collarbone, squeeze lats.'],
  ['Lat Pulldown Machine', 'Back', 'Lats', 'gym', 3, 10],
  ['Narrow Grip Pull Up', 'Back', 'Lats', 'home', 3, 8],
  ['One Arm Cable Seated Row', 'Back', 'Lats', 'gym', 3, 12],
  ['One Arm Lat Pulldown', 'Back', 'Lats', 'gym', 3, 12],
  ['One Arm Twisting Cable Floor Row', 'Back', 'Lats', 'gym', 3, 12],
  ['Pull Up', 'Back', 'Lats', 'home', 3, 8, 'Dead hang start, chest to bar without kipping.'],
  ['Pull Up On Angled Bar', 'Back', 'Lats', 'home', 3, 8],
  ['Push Up With Back Extension', 'Back', 'Lower Back, Lower Chest', 'home', 3, 10],
  ['Reverse Fly Machine With Overhand Grip', 'Back', 'Back Shoulder, Upper Back', 'gym', 3, 15],
  ['Reverse Fly Machine With Parallel Grip', 'Back', 'Back Shoulder, Upper Back', 'gym', 3, 15],
  ['Rope Face Pull', 'Back', 'Back Shoulder, Upper Back', 'gym', 3, 15],
  ['Rowing Ergometer', 'Back', 'Lats, Lower Back, Quads', 'gym', 1, 15],
  ['Seated Good Morning', 'Back', 'Lower Back', 'gym', 3, 12],
  ['Seated Row Machine', 'Back', 'Lats', 'gym', 3, 12],
  ['Shrug', 'Back', 'Upper Back', 'gym', 3, 15],
  ['Sliding Floor Pulldown', 'Back', 'Front Shoulder, Lats', 'home', 3, 12],
  ['Smith Machine Shrug', 'Back', 'Upper Back', 'gym', 3, 15],
  ['T-Bar Row', 'Back', 'Lats', 'gym', 3, 10],
  ['T-Bar Row Machine', 'Back', 'Back Shoulder', 'gym', 3, 10],
  ['Underhand Chair Inverted Row', 'Back', 'Lats', 'home', 3, 10],
  ['V-Bar Lat Pulldown', 'Back', 'Lats', 'gym', 3, 10],
  ['Wide Grip Barbell Upright Row', 'Back', 'Side Shoulder, Upper Back', 'gym', 3, 12],

  // ── Shoulders (28)
  ['Arnold Press', 'Shoulders', 'Front Shoulder', 'gym', 3, 10],
  ['Band Face Pull', 'Shoulders', 'Back Shoulder', 'band', 3, 15],
  ['Barbell Front Raise', 'Shoulders', 'Front Shoulder', 'gym', 3, 12],
  ['Barbell Shoulder Press', 'Shoulders', 'Front Shoulder', 'gym', 3, 8],
  ['Bent Knee Inverted Row', 'Shoulders', 'Back Shoulder', 'home', 3, 12],
  ['Cable Front Raise', 'Shoulders', 'Front Shoulder', 'gym', 3, 12],
  ['Cable Lateral Raise', 'Shoulders', 'Side Shoulder', 'gym', 3, 15],
  ['Cable Seated Rear Lateral Raise', 'Shoulders', 'Back Shoulder, Side Shoulder', 'gym', 3, 15],
  ['Cable Shoulder Press', 'Shoulders', 'Front Shoulder', 'gym', 3, 10],
  ['Chair Inverted Row', 'Shoulders', 'Back Shoulder', 'home', 3, 12],
  ['Dumbbell Iron Cross', 'Shoulders', 'Front Shoulder, Glutes, Side Shoulder', 'gym', 3, 12],
  ['Dumbbell Seesaw Press', 'Shoulders', 'Front Shoulder', 'gym', 3, 10],
  ['Dumbbell Shoulder Press', 'Shoulders', 'Front Shoulder', 'gym', 3, 10, 'Stack wrists directly over elbows at eye level.'],
  ['Front Raise', 'Shoulders', 'Front Shoulder', 'gym', 3, 12],
  ['Incline Dumbbell Front Raise', 'Shoulders', 'Front Shoulder', 'gym', 3, 12],
  ['Kettlebell Angled Press', 'Shoulders', 'Front Shoulder', 'home', 3, 10],
  ['Kettlebell Halo', 'Shoulders', 'Front Shoulder, Mobility', 'home', 3, 12],
  ['Kettlebell Seesaw Press', 'Shoulders', 'Front Shoulder', 'home', 3, 10],
  ['Lateral Raise', 'Shoulders', 'Side Shoulder', 'gym', 3, 15, 'Lead gently with elbows out to shoulder height.'],
  ['Lateral Raise Machine', 'Shoulders', 'Side Shoulder', 'gym', 3, 15],
  ['One Arm Band Lateral Raise', 'Shoulders', 'Side Shoulder', 'band', 3, 15],
  ['One Arm Cable Front Raise', 'Shoulders', 'Front Shoulder', 'gym', 3, 12],
  ['One Arm Cable Lateral Raise', 'Shoulders', 'Side Shoulder', 'gym', 3, 15],
  ['Reverse Push Up', 'Shoulders', 'Back Shoulder', 'home', 3, 12],
  ['Reverse Push Up On Chair', 'Shoulders', 'Back Shoulder', 'home', 3, 12],
  ['Seated Lateral Raise', 'Shoulders', 'Side Shoulder', 'gym', 3, 15],
  ['Seated Rear Lateral Raise', 'Shoulders', 'Side Shoulder, Rear Delt', 'gym', 3, 15],
  ['Shoulder Press Machine', 'Shoulders', 'Front Shoulder', 'gym', 3, 10],
  ['Smith Machine Shoulder Press', 'Shoulders', 'Front Shoulder', 'gym', 3, 10],

  // ── Biceps (35)
  ['Band Cross Chest Curl', 'Biceps', 'Outer Bicep', 'band', 3, 15],
  ['Band Curl', 'Biceps', 'Outer Bicep', 'band', 3, 15],
  ['Band Deep Curl', 'Biceps', 'Outer Bicep', 'band', 3, 15],
  ['Band High Curl', 'Biceps', 'Inner Bicep', 'band', 3, 15],
  ['Band Preacher Curl', 'Biceps', 'Inner Bicep', 'band', 3, 15],
  ['Barbell Curl', 'Biceps', 'Outer Bicep', 'gym', 3, 10, 'Elbows pinned to ribs, zero lower-back momentum.'],
  ['Barbell Drag Curl', 'Biceps', 'Outer Bicep', 'gym', 3, 10],
  ['Barbell Preacher Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 10],
  ['Barbell Reverse Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['Battle Ropes', 'Biceps', 'Front Shoulder, Inner Bicep', 'gym', 3, 30],
  ['Cable Curl With Curl Bar', 'Biceps', 'Inner Bicep', 'gym', 3, 12],
  ['Cable Curl With Lat Bar', 'Biceps', 'Outer Bicep', 'gym', 3, 12],
  ['Cable Rope Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['Chin Up', 'Biceps', 'Inner Bicep, Lats, Outer Bicep', 'home', 3, 8],
  ['Close Grip Lat Pulldown', 'Biceps', 'Inner Bicep, Lats, Outer Bicep', 'gym', 3, 10],
  ['Cross Body Hammer Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['Dumbbell Concentration Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 12],
  ['Dumbbell Curl', 'Biceps', 'Outer Bicep', 'gym', 3, 10],
  ['Dumbbell Reverse Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['EZ Bar Concentration Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 10],
  ['EZ Bar Reverse Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['Hammer Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 10, 'Neutral thumb-up grip, controlled 2s negative.'],
  ['Incline Dumbbell Curl', 'Biceps', 'Outer Bicep', 'gym', 3, 10],
  ['Incline Hammer Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['Olympic Parallel Bar Hammer Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 10],
  ['One Arm Cable Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 12],
  ['Outer Dumbbell Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 12],
  ['Plate Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['Preacher Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 10],
  ['Preacher Curl Machine', 'Biceps', 'Inner Bicep', 'gym', 3, 12],
  ['Preacher Hammer Curl', 'Biceps', 'Inner Bicep, Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['Prone Incline Barbell Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 10],
  ['Smith Machine Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 10],
  ['Wide Grip Barbell Curl', 'Biceps', 'Inner Bicep', 'gym', 3, 10],
  ['Zottman Curl', 'Biceps', 'Outer Bicep, Outer Forearm', 'gym', 3, 12],
  ['Zottman Preacher Curl', 'Biceps', 'Inner Bicep, Outer Bicep, Outer Forearm', 'gym', 3, 10],

  // ── Triceps (28)
  ['Band Lying Tricep Extension', 'Triceps', 'Outer Tricep', 'band', 3, 15],
  ['Band Overhead Tricep Extension', 'Triceps', 'Lower Tricep, Upper Tricep', 'band', 3, 15],
  ['Band Tricep Kickback', 'Triceps', 'Lower Tricep, Outer Tricep', 'band', 3, 15],
  ['Bench Dip', 'Triceps', 'Outer Tricep', 'home', 3, 15],
  ['Bench Tricep Extension', 'Triceps', 'Upper Tricep', 'home', 3, 12],
  ['Cable Push Down', 'Triceps', 'Outer Tricep', 'gym', 3, 12],
  ['Cable Underhand Tricep Pushdown', 'Triceps', 'Lower Tricep', 'gym', 3, 12],
  ['Chair Dip', 'Triceps', 'Lower Chest, Lower Tricep, Outer Tricep', 'home', 3, 12],
  ['Chest Dip', 'Triceps', 'Lower Chest, Lower Tricep, Outer Tricep', 'gym', 3, 10],
  ['Close Grip Barbell Bench Press', 'Triceps', 'Outer Tricep', 'gym', 3, 10],
  ['Close Grip Push Up', 'Triceps', 'Outer Tricep', 'home', 3, 15],
  ['Diamond Push Up', 'Triceps', 'Lower Tricep, Outer Tricep', 'home', 3, 12, 'Form diamond with thumbs/index fingers under sternum.'],
  ['Dumbbell Overhead Tricep Extension', 'Triceps', 'Lower Tricep, Upper Tricep', 'gym', 3, 12],
  ['Dumbbell Tricep Kickback', 'Triceps', 'Lower Tricep, Outer Tricep', 'gym', 3, 12],
  ['Floor Tricep Dips', 'Triceps', 'Outer Tricep', 'home', 3, 15],
  ['Forearm Push Up', 'Triceps', 'Outer Tricep', 'home', 3, 12],
  ['Kneeling Cable Tricep Extension', 'Triceps', 'Upper Tricep', 'gym', 3, 12],
  ['Kneeling Diamond Push Up', 'Triceps', 'Lower Tricep, Outer Tricep', 'home', 3, 15],
  ['Leaning Overhead Rope Tricep Extension', 'Triceps', 'Lower Tricep, Upper Tricep', 'gym', 3, 12],
  ['Lying Dumbbell Tricep Extension', 'Triceps', 'Lower Tricep, Outer Tricep', 'gym', 3, 10],
  ['Lying Tricep Extension', 'Triceps', 'Outer Tricep', 'gym', 3, 10],
  ['One Arm Band Leaning Overhead Extension', 'Triceps', 'Lower Tricep, Upper Tricep', 'band', 3, 15],
  ['One Arm Cable Tricep Kickback', 'Triceps', 'Lower Tricep, Outer Tricep', 'gym', 3, 12],
  ['One Arm Cable Underhand Extension', 'Triceps', 'Lower Tricep', 'gym', 3, 12],
  ['One Arm Lying Dumbbell Tricep Extension', 'Triceps', 'Lower Tricep, Outer Tricep', 'gym', 3, 12],
  ['One Arm Tricep Extension', 'Triceps', 'Lower Tricep, Upper Tricep', 'gym', 3, 12],
  ['Overhead Rope Tricep Extension', 'Triceps', 'Lower Tricep, Upper Tricep', 'gym', 3, 12],
  ['Rope Extension', 'Triceps', 'Lower Tricep, Outer Tricep', 'gym', 3, 12],
  ['Tricep Extension Machine', 'Triceps', 'Lower Tricep, Outer Tricep', 'gym', 3, 12],

  // ── Legs (49)
  ['Band Calf Raise', 'Legs', 'Calves', 'band', 3, 20],
  ['Band Hip Abduction', 'Legs', 'Outer Thigh', 'band', 3, 15],
  ['Band Split Squat Over Band', 'Legs', 'Quads', 'band', 3, 12],
  ['Band Squat Over Band', 'Legs', 'Glutes, Quads', 'band', 3, 15],
  ['Band Squat Twist', 'Legs', 'Glutes, Obliques, Quads', 'band', 3, 12],
  ['Barbell Forward Lunge', 'Legs', 'Quads', 'gym', 3, 10],
  ['Barbell Glute Bridge', 'Legs', 'Glutes', 'gym', 3, 12],
  ['Barbell Hip Thrust', 'Legs', 'Glutes', 'gym', 3, 10],
  ['Barbell Split Squat', 'Legs', 'Quads', 'gym', 3, 10],
  ['Barbell Split Squat On Bench', 'Legs', 'Quads', 'gym', 3, 10],
  ['Barbell Sumo Deadlift', 'Legs', 'Glutes, Hamstrings, Lower Back', 'gym', 3, 8],
  ['Bodyweight Squat', 'Legs', 'Glutes, Quads', 'home', 3, 15, 'Sit hips back to parallel, knees track over toes.'],
  ['Cable Assisted Nordic Leg Curl', 'Legs', 'Glutes, Hamstrings', 'gym', 3, 8],
  ['Cable Deadlift', 'Legs', 'Glutes', 'gym', 3, 12],
  ['Cable Hip Abduction', 'Legs', 'Outer Thigh', 'gym', 3, 15],
  ['Cable Hip Adduction', 'Legs', 'Inner Thigh', 'gym', 3, 15],
  ['Cable Hip Extension', 'Legs', 'Glutes, Hamstrings', 'gym', 3, 15],
  ['Calf Raise Machine', 'Legs', 'Calves', 'gym', 3, 15],
  ['Chair Calf Raise', 'Legs', 'Calves', 'home', 3, 20],
  ['Deadlift', 'Legs', 'Glutes, Hamstrings', 'gym', 3, 8, 'Brace lats tight, push the floor away symmetrically.'],
  ['Dumbbell Backwards Lunge', 'Legs', 'Quads', 'gym', 3, 10],
  ['Dumbbell Burpee', 'Legs', 'Glutes', 'gym', 3, 10],
  ['Dumbbell Calf Raise', 'Legs', 'Calves', 'gym', 3, 15],
  ['Dumbbell Goblet Squat', 'Legs', 'Glutes, Quads', 'gym', 3, 12],
  ['Dumbbell Plie Squat', 'Legs', 'Glutes, Inner Thigh', 'gym', 3, 12],
  ['Dumbbell Squat', 'Legs', 'Glutes, Quads', 'gym', 3, 12],
  ['Elliptical Conditioning', 'Legs', 'Quads', 'gym', 1, 15],
  ['Flutter Kick', 'Legs', 'Glutes, Hamstrings', 'home', 3, 20],
  ['Front Foot Elevated Goblet Split Squat', 'Legs', 'Glutes', 'gym', 3, 10],
  ['Front Squat', 'Legs', 'Quads', 'gym', 3, 8],
  ['Front Squat With Crossed Arms', 'Legs', 'Quads', 'gym', 3, 8],
  ['Glute Kickback Machine', 'Legs', 'Glutes', 'gym', 3, 12],
  ['Hack Squat Machine', 'Legs', 'Glutes, Quads', 'gym', 3, 10],
  ['Heel Touch Lateral Lunge', 'Legs', 'Glutes', 'home', 3, 12],
  ['Hip Abduction Machine', 'Legs', 'Outer Thigh', 'gym', 3, 15],
  ['Hip Adduction Machine', 'Legs', 'Inner Thigh', 'gym', 3, 15],
  ['Hip Thrust', 'Legs', 'Glutes', 'gym', 3, 12],
  ['Hyperextension', 'Legs', 'Glutes, Hamstrings, Lower Back', 'gym', 3, 12],
  ['Jump Lunge', 'Legs', 'Glutes, Quads', 'home', 3, 12],
  ['Jump Sprinter Lunge', 'Legs', 'Glutes', 'home', 3, 12],
  ['Jump Squat', 'Legs', 'Glutes, Quads', 'home', 3, 12],
  ['Leg Extension', 'Legs', 'Quads', 'gym', 3, 12],
  ['Leg Press', 'Legs', 'Quads', 'gym', 3, 12],
  ['Leg Press Calf Raise', 'Legs', 'Calves', 'gym', 3, 15],
  ['Leg Press Machine', 'Legs', 'Quads', 'gym', 3, 12],
  ['Low Bar Barbell Back Squat', 'Legs', 'Glutes, Hamstrings', 'gym', 3, 8],
  ['Lying Leg Curl', 'Legs', 'Hamstrings', 'gym', 3, 12],
  ['Mid Shin Stiff Legged Barbell Deadlift', 'Legs', 'Glutes, Hamstrings, Lower Back', 'gym', 3, 10],
  ['Narrow Squat On Book', 'Legs', 'Glutes, Quads', 'home', 3, 15],
  ['Recumbent Bike', 'Legs', 'Quads', 'gym', 1, 15],
  ['Reverse Hyper', 'Legs', 'Glutes, Hamstrings', 'gym', 3, 12],
  ['Seated Leg Curl Machine', 'Legs', 'Hamstrings', 'gym', 3, 12],
  ['Single Leg Box Squat', 'Legs', 'Glutes, Quads', 'home', 3, 10],
  ['Single Leg Dumbbell Deadlift', 'Legs', 'Glutes, Hamstrings, Lower Back', 'gym', 3, 10],
  ['Single Leg Heel Touch Squat', 'Legs', 'Glutes', 'home', 3, 10],
  ['Single Leg Squat', 'Legs', 'Glutes, Quads', 'home', 3, 8],
  ['Single Leg Stability Ball Squat', 'Legs', 'Glutes, Quads', 'home', 3, 12],
  ['Sled Push', 'Legs', 'Glutes, Quads', 'gym', 3, 20],
  ['Smith Machine Calf Raise', 'Legs', 'Calves', 'gym', 3, 15],
  ['Spiderman Burpee', 'Legs', 'Glutes, Outer Thigh, Upper Chest', 'home', 3, 10],
  ['Spin Bike', 'Legs', 'Quads', 'gym', 1, 15],
  ['Sprinter Lunge', 'Legs', 'Glutes', 'home', 3, 12],
  ['Squat', 'Legs', 'Glutes, Quads', 'gym', 3, 10],
  ['Stability Ball Leg Curl', 'Legs', 'Hamstrings', 'home', 3, 12],
  ['Stepmill', 'Legs', 'Calves, Glutes, Quads', 'gym', 1, 15],
  ['Stiff Legged Barbell Deadlift', 'Legs', 'Glutes, Hamstrings, Lower Back', 'gym', 3, 10],
  ['Straight Leg Kickback', 'Legs', 'Glutes, Hamstrings', 'home', 3, 15],
  ['Sumo Squat', 'Legs', 'Glutes, Quads', 'home', 3, 15],

  // ── Abs (36)
  ['Alternating Straight Leg Raise', 'Abs', 'Lower Abs', 'home', 3, 14],
  ['Assisted Straight Leg Raise', 'Abs', 'Lower Abs', 'home', 3, 12],
  ['Band Air Bike', 'Abs', 'Lower Abs, Obliques, Upper Abs', 'band', 3, 20],
  ['Band Crunch', 'Abs', 'Upper Abs', 'band', 3, 15],
  ['Band Overhead Side Bend', 'Abs', 'Obliques', 'band', 3, 15],
  ['Band Reverse Crunch With Hip Raise', 'Abs', 'Lower Abs', 'band', 3, 15],
  ['Band Twist', 'Abs', 'Obliques', 'band', 3, 16],
  ['Cable Oblique Crunch', 'Abs', 'Obliques', 'gym', 3, 15],
  ['Cable Seated Crunch', 'Abs', 'Upper Abs', 'gym', 3, 15],
  ['Cable Side Bend', 'Abs', 'Obliques', 'gym', 3, 15],
  ['Cable Twist', 'Abs', 'Obliques', 'gym', 3, 15],
  ['Cocoon', 'Abs', 'Lower Abs, Upper Abs', 'home', 3, 15],
  ['Crunch', 'Abs', 'Upper Abs', 'home', 3, 20],
  ['Crunch Machine', 'Abs', 'Upper Abs', 'gym', 3, 15],
  ['Decline Crunch', 'Abs', 'Upper Abs', 'gym', 3, 15],
  ['Decline Twist', 'Abs', 'Obliques, Upper Abs', 'gym', 3, 16],
  ['Elbow To Knee Crunch', 'Abs', 'Obliques', 'home', 3, 16],
  ['Elbow To Knee Sit Up', 'Abs', 'Obliques', 'home', 3, 16],
  ['Frog Crunch', 'Abs', 'Lower Abs, Upper Abs', 'home', 3, 15],
  ['Hanging Knee Tuck', 'Abs', 'Lower Abs', 'gym', 3, 12],
  ['Hanging Oblique Knee Tuck', 'Abs', 'Lower Abs, Obliques', 'gym', 3, 12],
  ['Hanging Straight Leg Raise', 'Abs', 'Lower Abs', 'gym', 3, 10],
  ['Incline Reverse Crunch', 'Abs', 'Lower Abs', 'gym', 3, 15],
  ['Incline Straight Leg Raise', 'Abs', 'Lower Abs', 'gym', 3, 12],
  ['Knee Tuck', 'Abs', 'Lower Abs', 'home', 3, 15],
  ['Kneeling Band Crunch', 'Abs', 'Upper Abs', 'band', 3, 15],
  ['Kneeling Cable Crunch', 'Abs', 'Upper Abs', 'gym', 3, 15],
  ['Leg Raise', 'Abs', 'Lower Abs', 'home', 3, 15],
  ['Lying Crunch Machine', 'Abs', 'Upper Abs', 'gym', 3, 15],
  ['Oblique Crunch', 'Abs', 'Obliques', 'home', 3, 16],
  ['Overhead Crunch Machine', 'Abs', 'Upper Abs', 'gym', 3, 15],
  ['Parallel Bar Straight Leg Raise Hold', 'Abs', 'Lower Abs', 'gym', 3, 12],
  ['Parallel Bar Twisting Leg Raise', 'Abs', 'Lower Abs, Obliques', 'gym', 3, 12],
  ['Plank', 'Abs', 'Lower Abs, Upper Abs', 'home', 3, 45, 'Hold 45s with posterior pelvic tilt and braced core.'],
  ['Reverse Crunch', 'Abs', 'Lower Abs', 'home', 3, 15],
  ['Rope Crunch', 'Abs', 'Upper Abs', 'gym', 3, 15],
  ['Straight Leg Raise To Knee Tuck', 'Abs', 'Lower Abs', 'home', 3, 12],
  ['Straight Leg Raise To Knee Tuck On Bench', 'Abs', 'Lower Abs', 'home', 3, 12],
  ['Straight Leg Raise With Hip Lift', 'Abs', 'Lower Abs', 'home', 3, 12],
  ['Superman Push Up', 'Abs', 'Lats, Lower Abs, Upper Abs', 'home', 3, 10],
  ['Weighted Decline Crunch', 'Abs', 'Upper Abs', 'gym', 3, 12],
  ['Weighted Hanging Leg Raise To Knee Tuck', 'Abs', 'Lower Abs', 'gym', 3, 10],
  ['Weighted Twisting Crunch', 'Abs', 'Lower Abs, Obliques, Upper Abs', 'gym', 3, 14],
  ['Wipers', 'Abs', 'Obliques', 'home', 3, 14],

  // ── Forearms / Excluded Defaults (4 from screenshot 21.02.24 (3))
  ['Barbell Reverse Wrist Curl', 'Forearms', 'Outer Forearm', 'gym', 3, 15],
  ['One Arm Dumbbell Reverse Wrist Curl', 'Forearms', 'Outer Forearm', 'gym', 3, 15],
  ['One Arm Dumbbell Wrist Curl', 'Forearms', 'Inner Forearm', 'gym', 3, 15],
  ['Seated Hammer Wrist Curl', 'Forearms', 'Outer Forearm', 'gym', 3, 15],
];

export const DEFAULT_EXCLUDED_EXERCISE_IDS = [
  'barbell-reverse-wrist-curl',
  'one-arm-dumbbell-reverse-wrist-curl',
  'one-arm-dumbbell-wrist-curl',
  'seated-hammer-wrist-curl',
];

function toId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const ARISE_EXERCISES: AriseExercise[] = exList.map(([name, muscleGroup, subTargets, equipment, defaultSets, defaultReps, cue]) => ({
  id: toId(name),
  name,
  muscleGroup,
  subTargets,
  equipment,
  defaultSets,
  defaultReps,
  cue: cue || `Controlled tempo, focus on ${subTargets}.`,
}));

export interface AriseProgramTemplate {
  id: string;
  rank: HunterGrade;
  name: string;
  splitDesc: string;
  exerciseIds: string[];
  isCustom?: boolean;
}

export const ARISE_PROGRAMS: AriseProgramTemplate[] = [
  { id: 'e-pull', rank: 'E', name: 'Pull Strength Foundation', splitDesc: 'Lat Pulldown, Dumbbell Row, Barbell Curl, Hammer Curl', exerciseIds: ['lat-pulldown', 'dumbbell-row', 'barbell-curl', 'hammer-curl'] },
  { id: 'd-push', rank: 'D', name: 'Push Power Foundation', splitDesc: 'Bench Press, Dumbbell Shoulder Press, Seated Lateral Raise, Cable Push Down', exerciseIds: ['bench-press', 'dumbbell-shoulder-press', 'seated-lateral-raise', 'cable-push-down'] },
  { id: 'c-legs', rank: 'C', name: 'Lower Body Awakening', splitDesc: 'Squat, Deadlift, Leg Press, Hanging Knee Tuck', exerciseIds: ['squat', 'deadlift', 'leg-press', 'hanging-knee-tuck'] },
  { id: 'b-upper', rank: 'B', name: 'Iron Upper Hypertrophy', splitDesc: 'Incline Dumbbell Press, T-Bar Row, Seated Rear Lateral Raise, Rope Crunch', exerciseIds: ['incline-dumbbell-press', 't-bar-row', 'seated-rear-lateral-raise', 'rope-crunch'] },
  { id: 'a-full', rank: 'A', name: 'Double Dungeon Full-Body', splitDesc: 'Bench Press, Lat Pulldown, Dumbbell Shoulder Press, Hammer Curl, Plank', exerciseIds: ['bench-press', 'lat-pulldown', 'dumbbell-shoulder-press', 'hammer-curl', 'plank'] },
  { id: 's-adaptive', rank: 'S', name: 'Adaptive Fighter Physique', splitDesc: 'Decline Barbell Bench Press, Pull Up, Single Leg Dumbbell Deadlift, Hanging Straight Leg Raise, Reverse Hyper', exerciseIds: ['decline-barbell-bench-press', 'pull-up', 'single-leg-dumbbell-deadlift', 'hanging-straight-leg-raise', 'reverse-hyper'] },
];

export interface AriseDailyQuest {
  questTitle: string;
  subtitle: string;
  dayNumber: number;
  exercises: {
    id: string;
    name: string;
    muscleGroup: Exclude<MuscleGroup, 'All' | 'Excluded'>;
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
  excludedIds: string[] = DEFAULT_EXCLUDED_EXERCISE_IDS,
  customPrograms: AriseProgramTemplate[] = []
): AriseDailyQuest {
  const allPrograms = [...customPrograms, ...ARISE_PROGRAMS];
  const splitIdx = ((dayIndex % allPrograms.length) + allPrograms.length) % allPrograms.length;
  const tpl = allPrograms[splitIdx];

  const isBodyweightOnly = profile.equipment === 'Bodyweight Only';
  const isHomeOnly = profile.equipment !== 'Full gym';
  const excludedSet = new Set(excludedIds);

  const isCompatibleExercise = (ex: AriseExercise): boolean => {
    if (excludedSet.has(ex.id)) return false;
    if (isBodyweightOnly) {
      if (ex.equipment !== 'home') return false;
      if (/\b(band|kettlebell|barbell|dumbbell|cable|machine|smith|ez[- ]bar)\b/i.test(`${ex.name} ${ex.cue || ''}`)) {
        return false;
      }
      return true;
    }
    if (isHomeOnly) {
      return ex.equipment !== 'gym';
    }
    return true;
  };

  const levelBoostSets = hunterLevel >= 25 ? 1 : 0;
  const setCount = isRelaxMode ? 2 : 3 + levelBoostSets;

  const usedIds = new Set<string>();
  const chosenExercises: AriseExercise[] = [];

  for (const id of tpl.exerciseIds) {
    const baseEx = ARISE_EXERCISES.find(ex => ex.id === id);
    if (!baseEx) continue;

    if (isCompatibleExercise(baseEx) && !usedIds.has(baseEx.id)) {
      chosenExercises.push(baseEx);
      usedIds.add(baseEx.id);
      continue;
    }

    // Find a unique compatible replacement in the same muscle group first, then any compatible unique exercise
    const sameGroupAlt = ARISE_EXERCISES.find(
      alt => alt.muscleGroup === baseEx.muscleGroup && isCompatibleExercise(alt) && !usedIds.has(alt.id)
    );
    if (sameGroupAlt) {
      chosenExercises.push(sameGroupAlt);
      usedIds.add(sameGroupAlt.id);
    } else {
      const anyCompatAlt = ARISE_EXERCISES.find(alt => isCompatibleExercise(alt) && !usedIds.has(alt.id));
      if (anyCompatAlt) {
        chosenExercises.push(anyCompatAlt);
        usedIds.add(anyCompatAlt.id);
      }
    }
  }

  const finalList = chosenExercises.length > 0
    ? chosenExercises
    : ARISE_EXERCISES.filter(e => isCompatibleExercise(e)).slice(0, 4);

  return {
    questTitle: isRelaxMode ? `${tpl.name} (Survival Floor)` : tpl.name,
    subtitle: isRelaxMode
      ? 'Relax Mode active — 2-set survival floor to protect recovery & streak'
      : `Day ${dayIndex + 1} Quest · Scales with Level ${hunterLevel}`,
    dayNumber: dayIndex + 1,
    exercises: finalList.map(ex => {
      const reps = isRelaxMode ? Math.max(6, Math.round(ex.defaultReps * 0.7)) : ex.defaultReps;
      return {
        id: ex.id,
        name: ex.name,
        muscleGroup: ex.muscleGroup,
        sets: setCount,
        repsPerSet: reps,
        totalTargetReps: setCount * reps,
        cue: ex.cue || ex.subTargets,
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

export function getMealsForDiet(pref: DietPreference = 'non-veg'): MealTemplateSlot[] {
  if (pref === 'veg') {
    return [
      { id: 'meal-breakfast', slot: 'Morning Fuel', time: '07:45 AM', proteinFocus: '35g Protein', suggestion: 'High-Protein Paneer Bhurji / Moong Chilla + Whey Oats + Almonds' },
      { id: 'meal-lunch', slot: 'Midday Plate', time: '01:00 PM', proteinFocus: '45g Protein', suggestion: 'Soya Chunks / Rajma-Chole + Mixed Dal + 2 Rotis / Rice + Curd' },
      { id: 'meal-pre', slot: 'Pre-Workout', time: '05:00 PM', proteinFocus: 'Clean Energy', suggestion: 'Black Coffee + Banana + Roasted Chana + 500ml Electrolytes' },
      { id: 'meal-post', slot: 'Post-Workout', time: '06:45 PM', proteinFocus: '35g Fast Protein', suggestion: '1 Scoop Whey Isolate / Greek Curd + Sprouts Salad' },
      { id: 'meal-dinner', slot: 'Recovery Dinner', time: '08:30 PM', proteinFocus: '40g Protein', suggestion: '150g Grilled Paneer / Tofu + Sautéed Veggies + Lentil Soup' },
    ];
  }
  if (pref === 'eggetarian') {
    return [
      { id: 'meal-breakfast', slot: 'Morning Fuel', time: '07:45 AM', proteinFocus: '38g Protein', suggestion: '4 Whole/White Egg Omelette + 2 Multigrain Toast + Fruit' },
      { id: 'meal-lunch', slot: 'Midday Plate', time: '01:00 PM', proteinFocus: '45g Protein', suggestion: 'Egg Curry / Paneer Bowl + Dal + Rice/Roti + Curd & Salad' },
      { id: 'meal-pre', slot: 'Pre-Workout', time: '05:00 PM', proteinFocus: 'Clean Energy', suggestion: 'Black Coffee + Banana / Honey Toast + 500ml Electrolytes' },
      { id: 'meal-post', slot: 'Post-Workout', time: '06:45 PM', proteinFocus: '35g Fast Protein', suggestion: 'Whey Isolate / 5 Boiled Egg Whites + Orange' },
      { id: 'meal-dinner', slot: 'Recovery Dinner', time: '08:30 PM', proteinFocus: '40g Protein', suggestion: 'Grilled Paneer / Egg Bhurji + Stir-Fry Vegetables' },
    ];
  }
  return [
    { id: 'meal-breakfast', slot: 'Morning Fuel', time: '07:45 AM', proteinFocus: '40g Protein', suggestion: '3–4 Eggs + Whey Oats / Paneer Bhurji + Banana + Almonds' },
    { id: 'meal-lunch', slot: 'Midday Plate', time: '01:00 PM', proteinFocus: '50g Protein', suggestion: '180g Chicken Breast / Fish + Dal + Rice/Roti + Curd & Salad' },
    { id: 'meal-pre', slot: 'Pre-Workout', time: '05:00 PM', proteinFocus: 'Clean Energy', suggestion: 'Black Coffee + Banana / Toast + 500ml Electrolytes' },
    { id: 'meal-post', slot: 'Post-Workout', time: '06:45 PM', proteinFocus: '35g Fast Protein', suggestion: 'Whey Isolate / 5 Egg Whites + Apple' },
    { id: 'meal-dinner', slot: 'Recovery Dinner', time: '08:30 PM', proteinFocus: '45g Protein', suggestion: 'Grilled Chicken / Fish / Paneer + Sautéed Veggies + Clear Soup' },
  ];
}

export const ARISE_MEAL_SLOTS = getMealsForDiet('non-veg');

export interface AriseWorkoutSetRecord {
  setIndex: number;
  weightKg: number;
  reps: number;
  completed: boolean;
}

export interface AriseWorkoutExerciseRecord {
  exerciseId: string;
  name: string;
  muscleGroup: MuscleGroup;
  sets: AriseWorkoutSetRecord[];
}

export interface AriseWorkoutSessionRecord {
  sessionId: string;
  date: string;
  questTitle: string;
  programId?: string;
  equipmentMode: string;
  startedAtMs: number;
  endedAtMs: number;
  durationMins: number;
  setsCompleted: number;
  totalSets: number;
  totalVolumeKg: number;
  xpAward: number;
  isPartial: boolean;
  exercises: AriseWorkoutExerciseRecord[];
}

/**
 * Recomputes total volume and completed sets for a normalized Arise workout session
 * after logging or editing set values.
 */
export function recalculateWorkoutSessionTotals(
  session: AriseWorkoutSessionRecord
): AriseWorkoutSessionRecord {
  let setsCompleted = 0;
  let totalSets = 0;
  let totalVolumeKg = 0;

  for (const ex of session.exercises || []) {
    for (const s of ex.sets || []) {
      totalSets += 1;
      if (s.completed) {
        setsCompleted += 1;
        totalVolumeKg += Math.max(0, Number(s.weightKg) || 0) * Math.max(0, Number(s.reps) || 0);
      }
    }
  }

  return {
    ...session,
    setsCompleted,
    totalSets,
    totalVolumeKg: Math.round(totalVolumeKg),
    isPartial: totalSets > 0 && setsCompleted < totalSets,
  };
}
