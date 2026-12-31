// ============================================
// CoachHub Database Types
// Auto-generated structure matching Supabase schema
// ============================================

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

// Enum types
export type UserType = 'coach' | 'athlete' | 'follower'
export type PostType = 'manual' | 'workout' | 'achievement' | 'pr' | 'streak_milestone'
export type Visibility = 'public' | 'followers' | 'private'
export type FollowStatus = 'pending' | 'active'
export type CoachAthleteStatus = 'pending' | 'active' | 'inactive'
export type InviteMethod = 'link' | 'application' | 'purchase'
export type AssignmentStatus = 'pending' | 'completed' | 'skipped'
export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced'
export type PbType = 'weight' | 'reps' | 'time' | 'distance'
export type MediaType = 'image' | 'video' | 'workout_card'
export type NotificationType = 'like' | 'comment' | 'follow' | 'workout_assigned' | 'workout_completed' | 'personal_best' | 'access_request' | 'access_answer' | 'questionnaire' | 'questionnaire_answer' | 'shared_deleted' | 'training_note' | 'welcome' | 'system_announcement' | 'message' | 'store_sale' | 'store_purchase' | 'store_seats_full' | 'store_application' | 'store_accepted' | 'store_declined' | 'store_delivered' | 'store_payment_failed' | 'store_cancelled' | 'store_ended' | 'store_refunded'
export type AttachmentType = 'image' | 'video'

// Sprint 13 — Pricing & Seat Management enums
export type SubscriptionTier = 'free' | 'coach' | 'team'
export type SubscriptionStatus = 'inactive' | 'trialing' | 'active' | 'past_due' | 'canceled' | 'paused'
export type BillingInterval = 'monthly' | 'annual'
export type UpgradePromptType = 'soft_nudge' | 'bonus_delight' | 'hard_gate' | 'followup'
export type UpgradePromptAction = 'dismissed' | 'upgrade_clicked' | 'downgraded'

// Sprint 9 — Training Planner enums
export type PlanStatus = 'draft' | 'active' | 'completed' | 'archived'
export type VolumeTarget = 'low' | 'moderate' | 'high'
export type IntensityTarget = 'low' | 'moderate' | 'high' | 'peak'
export type LoadMetric = 'tonnage' | 'relative_intensity' | 'rpe' | 'volume_load' | 'reps_only'
// Sprint 14: progression_pattern now holds a load_shapes.slug; legacy Sprint 13.5a values are tolerated.
export type ProgressionPattern = 'steady_build' | 'accumulate' | 'intensify' | 'peak' | 'maintain'
  | 'linear' | 'wave_3_1' | 'wave_2_1' | 'descending_sets' | 'step' | 'conjugate' | 'prilepin' | 'custom'
export type DeloadCadence = 'none' | 'every_3' | 'every_4' | 'final'
export type ExerciseLoadType = 'external_load' | 'bodyweight' | 'distance' | 'time' | 'contacts' | 'none'
export type ExerciseCategory = 'primary' | 'accessory' | 'warmup' | 'cooldown' | 'drill' | 'plyometric'
export type MovementPattern = 'squat' | 'hinge' | 'push' | 'pull' | 'carry' | 'locomotion' | 'rotation' | 'skill'
export type AiActionTaken = 'accepted' | 'modified' | 'rejected' | 'pending'
export type TemplateDifficulty = 'beginner' | 'intermediate' | 'advanced' | 'elite'

// Share settings for workout posts
export interface ShareSettings {
  show_duration?: boolean
  show_rpe?: boolean
  show_workout_name?: boolean
  show_exercise_details?: boolean
  highlight_pbs_only?: boolean
}

/** What a shared workout post shows. Written by the database from the athlete's share choices. */
export interface WorkoutCardData {
  workoutName: string
  duration: number | null
  completedAt?: string
  exercises: {
    name: string
    sets?: number | null
    reps?: string | null
    weight?: number | null
    duration?: number | null
    distance?: number | null
    isPb: boolean
  }[]
  shareSettings: {
    show_duration: boolean
    show_rpe: boolean
    show_workout_name: boolean
    show_exercise_details: boolean
    highlight_pbs_only: boolean
  }
  overallRpe?: number | null
  pbCount: number
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          username: string
          display_name: string
          avatar_url: string | null
          bio: string | null
          user_type: UserType
          is_private: boolean
          sport_ids: string[]
          onboarding_completed_at: string | null  // Sprint 14.5: null = still onboarding
          onboarding_flags: string[]              // tours seen, checklist dismissed, …
          shown_stats: string[]                   // stats chosen for the profile, see services/profileStats
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          username: string
          display_name: string
          avatar_url?: string | null
          bio?: string | null
          user_type: UserType
          is_private?: boolean
          sport_ids?: string[]
          onboarding_completed_at?: string | null
          onboarding_flags?: string[]
          shown_stats?: string[]
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          username?: string
          display_name?: string
          avatar_url?: string | null
          bio?: string | null
          user_type?: UserType
          is_private?: boolean
          sport_ids?: string[]
          onboarding_completed_at?: string | null
          onboarding_flags?: string[]
          shown_stats?: string[]
          updated_at?: string
        }
      }
      coach_profiles: {
        Row: {
          id: string
          qualifications: string | null
          is_verified: boolean
          verification_docs: string[]
          specialties: string[]
          experience_years: number | null
          location: string | null
          website_url: string | null
          accepts_athletes: boolean
          // Coach page (20270108)
          store_headline: string | null
          store_about: string | null
          store_video_url: string | null
          // Sprint 13 — Pricing & Seats
          subscription_tier: SubscriptionTier
          subscription_status: SubscriptionStatus
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          billing_interval: BillingInterval
          is_beta_user: boolean
          trial_ends_at: string | null
          subscription_started_at: string | null
          subscription_ends_at: string | null
          athlete_limit: number
          bonus_seats_granted: number
          peak_athlete_count: number
        }
        Insert: {
          id: string
          qualifications?: string | null
          is_verified?: boolean
          verification_docs?: string[]
          specialties?: string[]
          experience_years?: number | null
          location?: string | null
          website_url?: string | null
          accepts_athletes?: boolean
          // Sprint 13
          subscription_tier?: SubscriptionTier
          subscription_status?: SubscriptionStatus
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          billing_interval?: BillingInterval
          is_beta_user?: boolean
          trial_ends_at?: string | null
          subscription_started_at?: string | null
          subscription_ends_at?: string | null
          athlete_limit?: number
          bonus_seats_granted?: number
          peak_athlete_count?: number
        }
        Update: {
          qualifications?: string | null
          is_verified?: boolean
          verification_docs?: string[]
          specialties?: string[]
          experience_years?: number | null
          location?: string | null
          website_url?: string | null
          accepts_athletes?: boolean
          // Sprint 13
          subscription_tier?: SubscriptionTier
          subscription_status?: SubscriptionStatus
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          billing_interval?: BillingInterval
          is_beta_user?: boolean
          trial_ends_at?: string | null
          subscription_started_at?: string | null
          subscription_ends_at?: string | null
          athlete_limit?: number
          bonus_seats_granted?: number
          peak_athlete_count?: number
        }
      }
      athlete_profiles: {
        Row: {
          id: string
          date_of_birth: string | null
          height_cm: number | null
          weight_kg: number | null
          primary_sport_id: string | null
          competition_level: string | null
          injury_notes: string | null
          events: string[]   // Sprint 14.5 onboarding
          goals: string[]
        }
        Insert: {
          id: string
          date_of_birth?: string | null
          height_cm?: number | null
          weight_kg?: number | null
          primary_sport_id?: string | null
          competition_level?: string | null
          injury_notes?: string | null
          events?: string[]
          goals?: string[]
        }
        Update: {
          date_of_birth?: string | null
          height_cm?: number | null
          weight_kg?: number | null
          primary_sport_id?: string | null
          competition_level?: string | null
          injury_notes?: string | null
          events?: string[]
          goals?: string[]
        }
      }
      sports: {
        Row: {
          id: string
          name: string
          category: string | null
          icon: string | null
          is_approved: boolean
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          category?: string | null
          icon?: string | null
          is_approved?: boolean
          created_at?: string
        }
        Update: {
          name?: string
          category?: string | null
          icon?: string | null
          is_approved?: boolean
        }
      }
      posts: {
        Row: {
          id: string
          author_id: string
          content: string | null
          post_type: PostType
          workout_completion_id: string | null
          visibility: Visibility
          is_pinned: boolean
          likes_count: number
          comments_count: number
          created_at: string
          updated_at: string
          workout_card: WorkoutCardData | null
          topic: string | null
          edited_at: string | null
          moment_key: string | null
        }
        Insert: {
          id?: string
          author_id: string
          content?: string | null
          post_type: PostType
          workout_completion_id?: string | null
          visibility?: Visibility
          is_pinned?: boolean
          likes_count?: number
          comments_count?: number
          created_at?: string
          updated_at?: string
          topic?: string | null
          moment_key?: string | null
        }
        Update: {
          content?: string | null
          post_type?: PostType
          workout_completion_id?: string | null
          visibility?: Visibility
          is_pinned?: boolean
          likes_count?: number
          comments_count?: number
          updated_at?: string
          topic?: string | null
        }
      }
      post_media: {
        Row: {
          id: string
          post_id: string
          media_type: MediaType
          url: string | null
          thumbnail_url: string | null
          display_order: number
          alt_text: string | null
        }
        Insert: {
          id?: string
          post_id: string
          media_type: MediaType
          url?: string | null
          thumbnail_url?: string | null
          display_order?: number
          alt_text?: string | null
        }
        Update: {
          media_type?: MediaType
          url?: string | null
          thumbnail_url?: string | null
          display_order?: number
          alt_text?: string | null
        }
      }
      follows: {
        Row: {
          id: string
          follower_id: string
          following_id: string
          status: FollowStatus
          created_at: string
        }
        Insert: {
          id?: string
          follower_id: string
          following_id: string
          status?: FollowStatus
          created_at?: string
        }
        Update: {
          status?: FollowStatus
        }
      }
      likes: {
        Row: {
          id: string
          user_id: string
          post_id: string
          created_at: string
        }
        Insert: {
          id?: string
          user_id: string
          post_id: string
          created_at?: string
        }
        Update: never
      }
      comments: {
        Row: {
          id: string
          post_id: string
          author_id: string
          parent_id: string | null
          content: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          post_id: string
          author_id: string
          parent_id?: string | null
          content: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          content?: string
          updated_at?: string
        }
      }
      coach_athletes: {
        Row: {
          id: string
          coach_id: string
          athlete_id: string
          status: CoachAthleteStatus
          invited_via: InviteMethod | null
          invite_code: string | null
          started_at: string | null
          ended_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          athlete_id: string
          status?: CoachAthleteStatus
          invited_via?: InviteMethod | null
          invite_code?: string | null
          started_at?: string | null
          ended_at?: string | null
          created_at?: string
        }
        Update: {
          status?: CoachAthleteStatus
          invited_via?: InviteMethod | null
          invite_code?: string | null
          started_at?: string | null
          ended_at?: string | null
        }
      }
      invite_codes: {
        Row: {
          id: string
          coach_id: string
          code: string
          created_at: string
          expires_at: string | null
          is_active: boolean
        }
        Insert: {
          id?: string
          coach_id: string
          code: string
          created_at?: string
          expires_at?: string | null
          is_active?: boolean
        }
        Update: {
          code?: string
          expires_at?: string | null
          is_active?: boolean
        }
      }
      programs: {
        Row: {
          id: string
          coach_id: string
          name: string
          description: string | null
          sport_id: string | null
          duration_weeks: number | null
          difficulty: DifficultyLevel | null
          is_template: boolean
          is_published: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          name: string
          description?: string | null
          sport_id?: string | null
          duration_weeks?: number | null
          difficulty?: DifficultyLevel | null
          is_template?: boolean
          is_published?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          description?: string | null
          sport_id?: string | null
          duration_weeks?: number | null
          difficulty?: DifficultyLevel | null
          is_template?: boolean
          is_published?: boolean
          updated_at?: string
        }
      }
      program_weeks: {
        Row: {
          id: string
          program_id: string
          week_number: number
          name: string | null
          notes: string | null
        }
        Insert: {
          id?: string
          program_id: string
          week_number: number
          name?: string | null
          notes?: string | null
        }
        Update: {
          week_number?: number
          name?: string | null
          notes?: string | null
        }
      }
      workouts: {
        Row: {
          id: string
          coach_id: string
          program_week_id: string | null
          block_week_id: string | null
          name: string
          description: string | null
          day_of_week: number | null
          estimated_duration_min: number | null
          workout_type: string | null
          session_type: string | null
          session_focus: string[]
          target_rpe: number | null
          energy_system: string | null
          is_template: boolean
          is_library: boolean
          is_evolving: boolean
          evolution_weeks: number | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          program_week_id?: string | null
          block_week_id?: string | null
          name: string
          description?: string | null
          day_of_week?: number | null
          estimated_duration_min?: number | null
          workout_type?: string | null
          session_type?: string | null
          session_focus?: string[]
          target_rpe?: number | null
          energy_system?: string | null
          is_template?: boolean
          is_library?: boolean
          is_evolving?: boolean
          evolution_weeks?: number | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          program_week_id?: string | null
          block_week_id?: string | null
          name?: string
          description?: string | null
          day_of_week?: number | null
          estimated_duration_min?: number | null
          workout_type?: string | null
          session_type?: string | null
          session_focus?: string[]
          target_rpe?: number | null
          energy_system?: string | null
          is_template?: boolean
          is_library?: boolean
          is_evolving?: boolean
          evolution_weeks?: number | null
          updated_at?: string
        }
      }
      exercises: {
        Row: {
          id: string
          workout_id: string
          name: string
          description: string | null
          order_index: number
          sets: string | null
          reps: string | null
          weight_kg: number | null
          duration_seconds: number | null
          distance_meters: number | null
          rpe: number | null
          intensity_percent: number | null
          target_time_seconds: number | null
          rest_seconds: number | null
          notes: string | null
          video_url: string | null
          category: string | null
          movement_pattern: string | null
          intensity_prescription: string | null
          intensity_value: number | null
          tempo: string | null
          superset_group: number | null
          is_section_header: boolean
          is_lesson: boolean
        }
        Insert: {
          id?: string
          workout_id: string
          name: string
          description?: string | null
          order_index: number
          sets?: string | null
          reps?: string | null
          weight_kg?: number | null
          duration_seconds?: number | null
          distance_meters?: number | null
          rpe?: number | null
          intensity_percent?: number | null
          target_time_seconds?: number | null
          rest_seconds?: number | null
          notes?: string | null
          video_url?: string | null
          category?: string | null
          movement_pattern?: string | null
          intensity_prescription?: string | null
          intensity_value?: number | null
          tempo?: string | null
          superset_group?: number | null
          is_section_header?: boolean
          is_lesson?: boolean
        }
        Update: {
          name?: string
          description?: string | null
          order_index?: number
          sets?: string | null
          reps?: string | null
          weight_kg?: number | null
          duration_seconds?: number | null
          distance_meters?: number | null
          rpe?: number | null
          intensity_percent?: number | null
          target_time_seconds?: number | null
          rest_seconds?: number | null
          notes?: string | null
          video_url?: string | null
          category?: string | null
          movement_pattern?: string | null
          intensity_prescription?: string | null
          intensity_value?: number | null
          tempo?: string | null
          superset_group?: number | null
          is_section_header?: boolean
          is_lesson?: boolean
        }
      }
      workout_assignments: {
        Row: {
          id: string
          workout_id: string
          athlete_id: string
          coach_id: string
          assigned_date: string
          status: AssignmentStatus
          notes: string | null
          created_at: string
          plan_session_id: string | null
          plan_date: string | null
        }
        Insert: {
          id?: string
          workout_id: string
          athlete_id: string
          coach_id: string
          assigned_date: string
          status?: AssignmentStatus
          notes?: string | null
          created_at?: string
          plan_session_id?: string | null
          plan_date?: string | null
        }
        Update: {
          assigned_date?: string
          status?: AssignmentStatus
          notes?: string | null
        }
      }
      workout_completions: {
        Row: {
          id: string
          assignment_id: string
          athlete_id: string
          completed_at: string
          duration_minutes: number | null
          athlete_notes: string | null
          overall_rpe: number | null
          has_pb: boolean
          caption: string | null
          shared_exercise_ids: string[]
          share_settings: ShareSettings
          coach_feedback: string | null
          feedback_at: string | null
        }
        Insert: {
          id?: string
          assignment_id: string
          athlete_id: string
          completed_at?: string
          duration_minutes?: number | null
          athlete_notes?: string | null
          overall_rpe?: number | null
          has_pb?: boolean
          caption?: string | null
          shared_exercise_ids?: string[]
          share_settings?: ShareSettings
          coach_feedback?: string | null
          feedback_at?: string | null
        }
        Update: {
          completed_at?: string
          duration_minutes?: number | null
          athlete_notes?: string | null
          overall_rpe?: number | null
          has_pb?: boolean
          caption?: string | null
          shared_exercise_ids?: string[]
          share_settings?: ShareSettings
          coach_feedback?: string | null
          feedback_at?: string | null
        }
      }
      exercise_results: {
        Row: {
          id: string
          completion_id: string
          exercise_id: string
          sets_completed: number | null
          reps_completed: string | null
          weight_used_kg: number | null
          duration_seconds: number | null
          distance_meters: number | null
          rpe: number | null
          is_pb: boolean
          set_results: Json
          notes: string | null
        }
        Insert: {
          id?: string
          completion_id: string
          exercise_id: string
          sets_completed?: number | null
          reps_completed?: string | null
          weight_used_kg?: number | null
          duration_seconds?: number | null
          distance_meters?: number | null
          rpe?: number | null
          is_pb?: boolean
          set_results?: Json
          notes?: string | null
        }
        Update: {
          sets_completed?: number | null
          reps_completed?: string | null
          weight_used_kg?: number | null
          duration_seconds?: number | null
          distance_meters?: number | null
          rpe?: number | null
          is_pb?: boolean
          set_results?: Json
          notes?: string | null
        }
      }
      personal_bests: {
        Row: {
          id: string
          athlete_id: string
          exercise_name: string
          pb_type: PbType
          value: number
          achieved_at: string
          exercise_result_id: string | null
          source: 'logged' | 'self_reported'  // Sprint 14.5
        }
        Insert: {
          id?: string
          athlete_id: string
          exercise_name: string
          pb_type: PbType
          value: number
          achieved_at: string
          exercise_result_id?: string | null
          source?: 'logged' | 'self_reported'
        }
        Update: {
          exercise_name?: string
          pb_type?: PbType
          value?: number
          achieved_at?: string
          exercise_result_id?: string | null
          source?: 'logged' | 'self_reported'
        }
      }
      user_streaks: {
        Row: {
          id: string
          user_id: string
          current_streak: number
          longest_streak: number
          last_workout_date: string | null
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          current_streak?: number
          longest_streak?: number
          last_workout_date?: string | null
          updated_at?: string
        }
        Update: {
          current_streak?: number
          longest_streak?: number
          last_workout_date?: string | null
          updated_at?: string
        }
      }
      favorite_exercises: {
        Row: {
          id: string
          coach_id: string
          exercise_name: string
          exercise_defaults: Record<string, any>
          created_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          exercise_name: string
          exercise_defaults?: Record<string, any>
          created_at?: string
        }
        Update: {
          exercise_name?: string
          exercise_defaults?: Record<string, any>
        }
      }
      teams: {
        Row: {
          id: string
          coach_id: string
          name: string
          sport_id: string | null
          description: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          name: string
          sport_id?: string | null
          description?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          sport_id?: string | null
          description?: string | null
          updated_at?: string
        }
      }
      groups: {
        Row: {
          id: string
          coach_id: string
          team_id: string | null
          name: string
          sport_id: string | null
          description: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          team_id?: string | null
          name: string
          sport_id?: string | null
          description?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          team_id?: string | null
          name?: string
          sport_id?: string | null
          description?: string | null
          updated_at?: string
        }
      }
      group_members: {
        Row: {
          id: string
          group_id: string
          athlete_id: string
          joined_at: string
        }
        Insert: {
          id?: string
          group_id: string
          athlete_id: string
          joined_at?: string
        }
        Update: never
      }
      notifications: {
        Row: {
          id: string
          user_id: string
          actor_id: string | null
          type: string
          entity_type: string | null
          entity_id: string | null
          title: string
          message: string | null
          action_url: string | null
          is_read: boolean
          created_at: string
        }
        Insert: {
          id?: string
          user_id: string
          actor_id?: string | null
          type: string
          entity_type?: string | null
          entity_id?: string | null
          title: string
          message?: string | null
          action_url?: string | null
          is_read?: boolean
          created_at?: string
        }
        Update: {
          is_read?: boolean
        }
      }
      // ============================================
      // Sprint 9 — Training Planner Tables
      // ============================================
      plans: {
        Row: {
          id: string
          coach_id: string
          name: string
          sport_id: string | null
          start_date: string
          end_date: string
          goal_description: string | null
          periodization_model: string | null
          status: PlanStatus
          version: number
          ai_generated: boolean
          plan_type: string // 'single_session' | 'evolving_session' | 'block_plan' | 'season_plan'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          name: string
          sport_id?: string | null
          start_date: string
          end_date: string
          goal_description?: string | null
          periodization_model?: string | null
          status?: PlanStatus
          version?: number
          ai_generated?: boolean
          plan_type?: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          sport_id?: string | null
          start_date?: string
          end_date?: string
          goal_description?: string | null
          periodization_model?: string | null
          status?: PlanStatus
          version?: number
          ai_generated?: boolean
          plan_type?: string
          updated_at?: string
        }
      }
      plan_athletes: {
        Row: {
          id: string
          plan_id: string
          athlete_id: string
          group_id: string | null
          individual_notes: string | null
          created_at: string
        }
        Insert: {
          id?: string
          plan_id: string
          athlete_id: string
          group_id?: string | null
          individual_notes?: string | null
          created_at?: string
        }
        Update: {
          group_id?: string | null
          individual_notes?: string | null
        }
      }
      training_blocks: {
        Row: {
          id: string
          plan_id: string
          name: string
          block_type: string | null
          focus_tags: string[]
          order_index: number
          duration_weeks: number | null
          volume_target: VolumeTarget | null
          intensity_target: IntensityTarget | null
          ai_generated: boolean
          load_metric: LoadMetric
          progression_pattern: ProgressionPattern
          intensity_start: number | null
          intensity_end: number | null
          volume_start: number | null
          volume_end: number | null
          deload_week: number | null
          deload_volume_factor: number
          progression_params: Json
          deload_cadence: DeloadCadence
          week_overrides: Json
          modeled_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          plan_id: string
          name: string
          block_type?: string | null
          focus_tags?: string[]
          order_index: number
          duration_weeks?: number | null
          volume_target?: VolumeTarget | null
          intensity_target?: IntensityTarget | null
          ai_generated?: boolean
          load_metric?: LoadMetric
          progression_pattern?: ProgressionPattern
          intensity_start?: number | null
          intensity_end?: number | null
          volume_start?: number | null
          volume_end?: number | null
          deload_week?: number | null
          deload_volume_factor?: number
          progression_params?: Json
          deload_cadence?: DeloadCadence
          week_overrides?: Json
          modeled_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          block_type?: string | null
          focus_tags?: string[]
          order_index?: number
          duration_weeks?: number | null
          volume_target?: VolumeTarget | null
          intensity_target?: IntensityTarget | null
          ai_generated?: boolean
          load_metric?: LoadMetric
          progression_pattern?: ProgressionPattern
          intensity_start?: number | null
          intensity_end?: number | null
          volume_start?: number | null
          volume_end?: number | null
          deload_week?: number | null
          deload_volume_factor?: number
          progression_params?: Json
          deload_cadence?: DeloadCadence
          week_overrides?: Json
          modeled_at?: string | null
          updated_at?: string
        }
      }
      block_weeks: {
        Row: {
          id: string
          training_block_id: string
          week_number: number
          name: string | null
          volume_modifier: number
          intensity_modifier: number
          is_deload: boolean
          is_taper: boolean
          is_pinned: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          training_block_id: string
          week_number: number
          name?: string | null
          volume_modifier?: number
          intensity_modifier?: number
          is_deload?: boolean
          is_taper?: boolean
          is_pinned?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          week_number?: number
          name?: string | null
          volume_modifier?: number
          intensity_modifier?: number
          is_deload?: boolean
          is_taper?: boolean
          is_pinned?: boolean
          updated_at?: string
        }
      }
      plan_sessions: {
        Row: {
          id: string
          block_week_id: string
          day_of_week: number
          workout_id: string | null  // nullable: sessions are self-contained by default (Sprint 12)
          order_index: number
          session_data: Json         // JSONB exercise data for self-contained sessions
          session_name: string | null
          is_generated: boolean             // Sprint 14: written by the Block Modeler
          canonical_session_id: string | null  // Sprint 14: matching Week 1 plan_sessions row
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          block_week_id: string
          day_of_week: number
          workout_id?: string | null
          order_index?: number
          session_data?: Json
          session_name?: string | null
          is_generated?: boolean
          canonical_session_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          day_of_week?: number
          workout_id?: string | null
          order_index?: number
          session_data?: Json
          session_name?: string | null
          is_generated?: boolean
          canonical_session_id?: string | null
          updated_at?: string
        }
      }
      // DEPRECATED Sprint 14: canonical Week 1 now lives in plan_sessions (week 1). Not dropped (0 rows).
      block_sessions: {
        Row: {
          id: string
          training_block_id: string
          workout_id: string
          session_day: number
          order_index: number
          created_at: string
        }
        Insert: {
          id?: string
          training_block_id: string
          workout_id: string
          session_day: number
          order_index?: number
          created_at?: string
        }
        Update: {
          training_block_id?: string
          workout_id?: string
          session_day?: number
          order_index?: number
        }
      }
      exercise_library: {
        Row: {
          id: string
          name: string
          coach_id: string | null
          sport_id: string | null
          category: ExerciseCategory | null
          movement_pattern: MovementPattern | null
          equipment: string[]
          muscle_groups: string[]
          video_url: string | null
          cues: string | null
          is_approved: boolean
          load_type: ExerciseLoadType | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          coach_id?: string | null
          sport_id?: string | null
          category?: ExerciseCategory | null
          movement_pattern?: MovementPattern | null
          equipment?: string[]
          muscle_groups?: string[]
          video_url?: string | null
          cues?: string | null
          is_approved?: boolean
          load_type?: ExerciseLoadType | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          coach_id?: string | null
          sport_id?: string | null
          category?: ExerciseCategory | null
          movement_pattern?: MovementPattern | null
          equipment?: string[]
          muscle_groups?: string[]
          video_url?: string | null
          cues?: string | null
          is_approved?: boolean
          load_type?: ExerciseLoadType | null
          updated_at?: string
        }
      }
      readiness_logs: {
        Row: {
          id: string
          athlete_id: string
          log_date: string
          subjective_score: number | null
          sleep_quality: number | null
          sleep_hours: number | null
          muscle_soreness: number | null
          energy_level: number | null
          stress_level: number | null
          hrv: number | null
          resting_hr: number | null
          source: string
          raw_data: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          athlete_id: string
          log_date: string
          subjective_score?: number | null
          sleep_quality?: number | null
          sleep_hours?: number | null
          muscle_soreness?: number | null
          energy_level?: number | null
          stress_level?: number | null
          hrv?: number | null
          resting_hr?: number | null
          source?: string
          raw_data?: Json | null
          created_at?: string
        }
        Update: {
          log_date?: string
          subjective_score?: number | null
          sleep_quality?: number | null
          sleep_hours?: number | null
          muscle_soreness?: number | null
          energy_level?: number | null
          stress_level?: number | null
          hrv?: number | null
          resting_hr?: number | null
          source?: string
          raw_data?: Json | null
        }
      }
      session_feedback: {
        Row: {
          id: string
          completion_id: string
          session_rpe: number | null
          soreness_post: number | null
          energy_post: number | null
          notes: string | null
          created_at: string
        }
        Insert: {
          id?: string
          completion_id: string
          session_rpe?: number | null
          soreness_post?: number | null
          energy_post?: number | null
          notes?: string | null
          created_at?: string
        }
        Update: {
          session_rpe?: number | null
          soreness_post?: number | null
          energy_post?: number | null
          notes?: string | null
        }
      }
      athlete_assessments: {
        Row: {
          id: string
          athlete_id: string
          coach_id: string
          assessment_type: string
          data: Json
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          athlete_id: string
          coach_id: string
          assessment_type: string
          data?: Json
          created_at?: string
          updated_at?: string
        }
        Update: {
          assessment_type?: string
          data?: Json
          updated_at?: string
        }
      }
      ai_plan_logs: {
        Row: {
          id: string
          coach_id: string
          context_type: string
          context_id: string | null
          prompt_summary: string | null
          suggestion: Json | null
          action_taken: AiActionTaken | null
          coach_notes: string | null
          created_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          context_type: string
          context_id?: string | null
          prompt_summary?: string | null
          suggestion?: Json | null
          action_taken?: AiActionTaken | null
          coach_notes?: string | null
          created_at?: string
        }
        Update: {
          action_taken?: AiActionTaken | null
          coach_notes?: string | null
        }
      }
      plan_changelog: {
        Row: {
          id: string
          plan_id: string
          version: number
          changed_by: string
          change_type: string
          change_summary: string | null
          metadata: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          plan_id: string
          version?: number
          changed_by: string
          change_type?: string
          change_summary?: string | null
          metadata?: Json | null
          created_at?: string
        }
        Update: {
          change_summary?: string | null
          metadata?: Json | null
        }
      }
      load_shapes: {
        Row: {
          slug: string
          name: string
          coach_line: string
          best_for: string[]
          default_deload: DeloadCadence
          formula: Json
          sort_order: number
          is_active: boolean
        }
        Insert: {
          slug: string
          name: string
          coach_line: string
          best_for?: string[]
          default_deload?: DeloadCadence
          formula: Json
          sort_order?: number
          is_active?: boolean
        }
        Update: {
          name?: string
          coach_line?: string
          best_for?: string[]
          default_deload?: DeloadCadence
          formula?: Json
          sort_order?: number
          is_active?: boolean
        }
      }
      progression_levers: {
        Row: {
          slug: string
          name: string
          coach_line: string
          applies_to: string[]
          default_step: number | null
          step_unit: string | null
          sort_order: number
          is_active: boolean
        }
        Insert: {
          slug: string
          name: string
          coach_line: string
          applies_to?: string[]
          default_step?: number | null
          step_unit?: string | null
          sort_order?: number
          is_active?: boolean
        }
        Update: {
          name?: string
          coach_line?: string
          applies_to?: string[]
          default_step?: number | null
          step_unit?: string | null
          sort_order?: number
          is_active?: boolean
        }
      }
      week_templates: {
        Row: {
          id: string
          slug: string | null
          coach_id: string | null
          name: string
          coach_line: string | null
          sport_tags: string[]
          methodology_short_name: string | null
          level: 'beginner' | 'intermediate' | 'advanced' | 'elite' | null
          shape: string
          deload: DeloadCadence
          weeks: number
          days: Json
          is_public: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          slug?: string | null
          coach_id?: string | null
          name: string
          coach_line?: string | null
          sport_tags?: string[]
          methodology_short_name?: string | null
          level?: 'beginner' | 'intermediate' | 'advanced' | 'elite' | null
          shape?: string
          deload?: DeloadCadence
          weeks?: number
          days: Json
          is_public?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          slug?: string | null
          name?: string
          coach_line?: string | null
          sport_tags?: string[]
          methodology_short_name?: string | null
          level?: 'beginner' | 'intermediate' | 'advanced' | 'elite' | null
          shape?: string
          deload?: DeloadCadence
          weeks?: number
          days?: Json
          is_public?: boolean
          updated_at?: string
        }
      }
      periodization_templates: {
        Row: {
          id: string
          coach_id: string | null
          name: string
          sport_id: string | null
          duration_weeks: number
          structure: Json
          difficulty: TemplateDifficulty | null
          is_public: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id?: string | null
          name: string
          sport_id?: string | null
          duration_weeks: number
          structure: Json
          difficulty?: TemplateDifficulty | null
          is_public?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          sport_id?: string | null
          duration_weeks?: number
          structure?: Json
          difficulty?: TemplateDifficulty | null
          is_public?: boolean
          updated_at?: string
        }
      }
      ai_chat_sessions: {
        Row: {
          id: string
          plan_id: string
          coach_id: string
          title: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          plan_id: string
          coach_id: string
          title?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          title?: string | null
          updated_at?: string
        }
      }
      ai_chat_messages: {
        Row: {
          id: string
          session_id: string
          role: 'user' | 'assistant'
          content: string
          plan_data: Json | null
          session_data: Json | null
          tokens_used: number | null
          created_at: string
        }
        Insert: {
          id?: string
          session_id: string
          role: 'user' | 'assistant'
          content: string
          plan_data?: Json | null
          session_data?: Json | null
          tokens_used?: number | null
          created_at?: string
        }
        Update: {
          content?: string
          plan_data?: Json | null
          session_data?: Json | null
        }
      }
      // ============================================
      // Sprint 11 — Messaging
      // ============================================
      conversations: {
        Row: {
          id: string
          participant_1_id: string
          participant_2_id: string
          last_message_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          participant_1_id: string
          participant_2_id: string
          last_message_at?: string | null
          created_at?: string
        }
        Update: {
          last_message_at?: string | null
        }
      }
      messages: {
        Row: {
          id: string
          conversation_id: string
          sender_id: string
          content: string
          attachment_url: string | null
          attachment_type: string | null
          is_read: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          conversation_id: string
          sender_id: string
          content: string
          attachment_url?: string | null
          attachment_type?: string | null
          is_read?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          content?: string
          is_read?: boolean
          updated_at?: string
        }
      }
      // ============================================
      // Sprint 10 — Smart Import + Philosophy Detection
      // ============================================
      coach_philosophy: {
        Row: {
          id: string
          coach_id: string
          programs_analyzed: number
          last_analysis_at: string | null
          next_analysis_threshold: number
          primary_periodization: string[] | null
          avg_mesocycle_length_weeks: number | null
          typical_deload_frequency: number | null
          volume_progression_pattern: string | null
          intensity_distribution: Json | null
          top_exercises: Json | null
          movement_patterns: Json | null
          coaching_style_summary: string | null
          recommendations: string[] | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          programs_analyzed?: number
          last_analysis_at?: string | null
          next_analysis_threshold?: number
          primary_periodization?: string[] | null
          avg_mesocycle_length_weeks?: number | null
          typical_deload_frequency?: number | null
          volume_progression_pattern?: string | null
          intensity_distribution?: Json | null
          top_exercises?: Json | null
          movement_patterns?: Json | null
          coaching_style_summary?: string | null
          recommendations?: string[] | null
        }
        Update: {
          programs_analyzed?: number
          last_analysis_at?: string | null
          next_analysis_threshold?: number
          primary_periodization?: string[] | null
          avg_mesocycle_length_weeks?: number | null
          typical_deload_frequency?: number | null
          volume_progression_pattern?: string | null
          intensity_distribution?: Json | null
          top_exercises?: Json | null
          movement_patterns?: Json | null
          coaching_style_summary?: string | null
          recommendations?: string[] | null
          updated_at?: string
        }
      }
      import_history: {
        Row: {
          id: string
          coach_id: string
          file_name: string
          file_type: string
          file_size_bytes: number | null
          storage_path: string | null
          ai_model_used: string | null
          processing_cost_usd: number | null
          processing_time_ms: number | null
          programs_imported: number
          workouts_imported: number
          exercises_imported: number
          detected_periodization: string | null
          detected_duration_weeks: number | null
          detected_sport: string | null
          detected_plan_type: string | null
          plan_type_confidence: number | null
          status: string
          error_message: string | null
          created_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          file_name: string
          file_type: string
          file_size_bytes?: number | null
          storage_path?: string | null
          ai_model_used?: string | null
          processing_cost_usd?: number | null
          processing_time_ms?: number | null
          programs_imported?: number
          workouts_imported?: number
          exercises_imported?: number
          detected_periodization?: string | null
          detected_duration_weeks?: number | null
          detected_sport?: string | null
          detected_plan_type?: string | null
          plan_type_confidence?: number | null
          status?: string
          error_message?: string | null
        }
        Update: {
          storage_path?: string | null
          ai_model_used?: string | null
          processing_cost_usd?: number | null
          processing_time_ms?: number | null
          programs_imported?: number
          workouts_imported?: number
          exercises_imported?: number
          detected_periodization?: string | null
          detected_duration_weeks?: number | null
          detected_sport?: string | null
          detected_plan_type?: string | null
          plan_type_confidence?: number | null
          status?: string
          error_message?: string | null
        }
      }
      // ============================================
      // Sprint 13 — Pricing & Seat Management
      // ============================================
      upgrade_prompts: {
        Row: {
          id: string
          coach_id: string
          prompt_type: UpgradePromptType
          trigger_athlete_count: number
          current_tier: SubscriptionTier
          action_taken: UpgradePromptAction | null
          shown_at: string
          acted_at: string | null
        }
        Insert: {
          id?: string
          coach_id: string
          prompt_type: UpgradePromptType
          trigger_athlete_count: number
          current_tier: SubscriptionTier
          action_taken?: UpgradePromptAction | null
          shown_at?: string
          acted_at?: string | null
        }
        Update: {
          action_taken?: UpgradePromptAction | null
          acted_at?: string | null
        }
      }
      // ============================================
      // Coach Abbreviation Glossary
      // ============================================
      coach_abbreviations: {
        Row: {
          id: string
          coach_id: string
          abbreviation: string
          expansion: string
          sport_context: string[]
          usage_count: number
          source: 'manual' | 'import_correction' | 'bulk'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          abbreviation: string
          expansion: string
          sport_context?: string[]
          usage_count?: number
          source?: 'manual' | 'import_correction' | 'bulk'
          created_at?: string
          updated_at?: string
        }
        Update: {
          expansion?: string
          sport_context?: string[]
          usage_count?: number
          source?: string
          updated_at?: string
        }
      }
      // Sprint 15 — storefront (20261104_storefront.sql)
      coach_payout_accounts: {
        Row: {
          coach_id: string
          stripe_account_id: string
          country: string | null
          default_currency: string | null
          charges_enabled: boolean
          payouts_enabled: boolean
          details_submitted: boolean
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
      }
      store_products: {
        Row: {
          id: string
          coach_id: string
          kind: StoreProductKind
          title: string
          description: string | null
          price_cents: number
          currency: StoreCurrency
          billing_interval: StoreInterval | null
          plan_id: string | null
          group_id: string | null
          is_published: boolean
          sort_order: number
          requires_application: boolean
          joins_roster: boolean
          max_active: number | null
          turnaround_days: number | null
          buyer_question: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          coach_id: string
          kind: StoreProductKind
          title: string
          description?: string | null
          price_cents: number
          currency?: StoreCurrency
          billing_interval?: StoreInterval | null
          plan_id?: string | null
          group_id?: string | null
          is_published?: boolean
          sort_order?: number
          requires_application?: boolean
          joins_roster?: boolean
          max_active?: number | null
          turnaround_days?: number | null
          buyer_question?: string | null
          updated_at?: string
        }
        Update: {
          kind?: StoreProductKind
          title?: string
          description?: string | null
          price_cents?: number
          currency?: StoreCurrency
          billing_interval?: StoreInterval | null
          plan_id?: string | null
          group_id?: string | null
          is_published?: boolean
          sort_order?: number
          requires_application?: boolean
          joins_roster?: boolean
          max_active?: number | null
          turnaround_days?: number | null
          buyer_question?: string | null
          updated_at?: string
        }
      }
      store_orders: {
        Row: {
          id: string
          product_id: string | null
          coach_id: string
          buyer_id: string
          kind: StoreProductKind
          title: string
          amount_cents: number
          currency: string
          billing_interval: string | null
          application_fee_cents: number
          status: StoreOrderStatus
          stripe_account_id: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          stripe_subscription_id: string | null
          current_period_end: string | null
          cancel_at_period_end: boolean
          ended_by_coach: boolean
          fulfilled_at: string | null
          plan_id: string | null
          group_id: string | null
          start_date: string | null
          question: string | null
          answer: string | null
          due_date: string | null
          delivered_at: string | null
          stripe_customer_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
      }
      // 20270108_storefront_round_3.sql. Written only by Edge Functions and database functions.
      store_payments: {
        Row: {
          id: string
          order_id: string
          coach_id: string
          buyer_id: string
          amount_cents: number
          fee_cents: number
          refunded_cents: number
          currency: string
          stripe_payment_intent_id: string | null
          stripe_invoice_id: string | null
          paid_at: string
        }
        Insert: never
        Update: never
      }
      store_reviews: {
        Row: {
          order_id: string
          coach_id: string
          buyer_id: string
          rating: number
          body: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
      }
      coach_applications: {
        Row: {
          id: string
          coach_id: string
          athlete_id: string
          product_id: string | null
          message: string
          status: ApplicationStatus
          reply: string | null
          created_at: string
          decided_at: string | null
        }
        Insert: never
        Update: never
      }
    }
  }
}

export type StoreProductKind = 'program' | 'service' | 'coaching' | 'squad'
export type StoreCurrency = 'aud' | 'usd' | 'nzd' | 'gbp' | 'eur' | 'cad'
export type StoreInterval = 'week' | 'month'
export type StoreOrderStatus = 'pending' | 'paid' | 'active' | 'past_due' | 'canceled' | 'refunded' | 'expired'
export type ApplicationStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn'
export type StorePayment = Database['public']['Tables']['store_payments']['Row']
export type StoreReview = Database['public']['Tables']['store_reviews']['Row']
export type CoachApplication = Database['public']['Tables']['coach_applications']['Row']
export type StoreProduct = Database['public']['Tables']['store_products']['Row']
export type StoreOrder = Database['public']['Tables']['store_orders']['Row']
export type CoachPayoutAccount = Database['public']['Tables']['coach_payout_accounts']['Row']

// Convenience types for common use cases
export type Profile = Database['public']['Tables']['profiles']['Row']
export type ProfileInsert = Database['public']['Tables']['profiles']['Insert']
export type ProfileUpdate = Database['public']['Tables']['profiles']['Update']

export type Post = Database['public']['Tables']['posts']['Row']
export type PostInsert = Database['public']['Tables']['posts']['Insert']

export type PostMedia = Database['public']['Tables']['post_media']['Row']

export type Sport = Database['public']['Tables']['sports']['Row']

export type CoachProfile = Database['public']['Tables']['coach_profiles']['Row']
export type AthleteProfile = Database['public']['Tables']['athlete_profiles']['Row']

export type Program = Database['public']['Tables']['programs']['Row']
export type ProgramWeek = Database['public']['Tables']['program_weeks']['Row']
export type Workout = Database['public']['Tables']['workouts']['Row']
export type Exercise = Database['public']['Tables']['exercises']['Row']
export type WorkoutCompletion = Database['public']['Tables']['workout_completions']['Row']
export type ExerciseResult = Database['public']['Tables']['exercise_results']['Row']

// Extended types with relations
export interface PostWithAuthor extends Post {
  author: Profile
  media: PostMedia[]
}

export interface PostWithDetails extends PostWithAuthor {
  workout_completion?: WorkoutCompletionWithDetails | null
  is_liked?: boolean
}

export interface WorkoutCompletionWithDetails extends WorkoutCompletion {
  exercise_results: ExerciseResultWithExercise[]
}

export interface ExerciseResultWithExercise extends ExerciseResult {
  exercise: Exercise
}

export type UserStreak = Database['public']['Tables']['user_streaks']['Row']
export type FavoriteExercise = Database['public']['Tables']['favorite_exercises']['Row']

export type Team = Database['public']['Tables']['teams']['Row']
export type TeamInsert = Database['public']['Tables']['teams']['Insert']
export type Group = Database['public']['Tables']['groups']['Row']
export type GroupInsert = Database['public']['Tables']['groups']['Insert']
export type GroupMember = Database['public']['Tables']['group_members']['Row']

export interface GroupWithDetails extends Group {
  team?: Team | null
  sport?: Sport | null
  members?: (GroupMember & { athlete: Profile })[]
  member_count?: number
}

export interface TeamWithGroups extends Team {
  sport?: Sport | null
  groups?: Group[]
}

// Sprint 9 — Training Planner convenience types
export type Plan = Database['public']['Tables']['plans']['Row']
export type PlanInsert = Database['public']['Tables']['plans']['Insert']
export type PlanUpdate = Database['public']['Tables']['plans']['Update']

export type PlanAthlete = Database['public']['Tables']['plan_athletes']['Row']
export type PlanAthleteInsert = Database['public']['Tables']['plan_athletes']['Insert']

export type TrainingBlock = Database['public']['Tables']['training_blocks']['Row']
export type TrainingBlockInsert = Database['public']['Tables']['training_blocks']['Insert']
export type TrainingBlockUpdate = Database['public']['Tables']['training_blocks']['Update']

export type BlockWeek = Database['public']['Tables']['block_weeks']['Row']
export type BlockWeekInsert = Database['public']['Tables']['block_weeks']['Insert']

export type ExerciseLibraryItem = Database['public']['Tables']['exercise_library']['Row']
export type ExerciseLibraryInsert = Database['public']['Tables']['exercise_library']['Insert']

export type ReadinessLog = Database['public']['Tables']['readiness_logs']['Row']
export type ReadinessLogInsert = Database['public']['Tables']['readiness_logs']['Insert']

export type SessionFeedback = Database['public']['Tables']['session_feedback']['Row']
export type SessionFeedbackInsert = Database['public']['Tables']['session_feedback']['Insert']

export type AthleteAssessment = Database['public']['Tables']['athlete_assessments']['Row']
export type AiPlanLog = Database['public']['Tables']['ai_plan_logs']['Row']

export type PeriodizationTemplate = Database['public']['Tables']['periodization_templates']['Row']
export type PeriodizationTemplateInsert = Database['public']['Tables']['periodization_templates']['Insert']

export type PlanChangelog = Database['public']['Tables']['plan_changelog']['Row']
export type PlanChangelogInsert = Database['public']['Tables']['plan_changelog']['Insert']

// Extended types with relations
export interface PlanWithDetails extends Plan {
  sport?: Sport | null
  athletes?: (PlanAthlete & { athlete: Profile })[]
  blocks?: TrainingBlock[]
}

export interface TrainingBlockWithWeeks extends TrainingBlock {
  weeks?: BlockWeek[]
}

export interface BlockWeekWithWorkouts extends BlockWeek {
  workouts?: Workout[]
}

// Coach Abbreviation Glossary
export type CoachAbbreviationRow = Database['public']['Tables']['coach_abbreviations']['Row']
export type CoachAbbreviationInsert = Database['public']['Tables']['coach_abbreviations']['Insert']

// AI Chat types
export type AiChatSession = Database['public']['Tables']['ai_chat_sessions']['Row']
export type AiChatSessionInsert = Database['public']['Tables']['ai_chat_sessions']['Insert']
export type AiChatMessage = Database['public']['Tables']['ai_chat_messages']['Row']
export type AiChatMessageInsert = Database['public']['Tables']['ai_chat_messages']['Insert']

// Sprint 13 — Pricing & Seat Management
export type UpgradePrompt = Database['public']['Tables']['upgrade_prompts']['Row']
export type UpgradePromptInsert = Database['public']['Tables']['upgrade_prompts']['Insert']

// Sprint 13.5 — Mesocycle Progression
export type BlockSession = Database['public']['Tables']['block_sessions']['Row']
export type BlockSessionInsert = Database['public']['Tables']['block_sessions']['Insert']
export type BlockSessionUpdate = Database['public']['Tables']['block_sessions']['Update']
