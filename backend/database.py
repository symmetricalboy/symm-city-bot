import asyncpg
import json
import os
import logging
import time
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)


class Database:
    def __init__(self):
        self.pool = None
        self._config_cache = None
        self._config_cache_time = 0
        self.has_pgvector = False

    async def connect(self):
        database_url = os.getenv("DATABASE_URL")
        if not database_url:
            raise ValueError("DATABASE_URL is not set in the environment.")

        self.pool = await asyncpg.create_pool(database_url)
        await self.init_db()
        logger.info("Connected to the database successfully.")

    async def disconnect(self):
        if self.pool:
            await self.pool.close()

    async def init_db(self):
        if not self.pool:
            return

        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                CREATE TABLE IF NOT EXISTS bot_config (
                    id INTEGER PRIMARY KEY DEFAULT 1,
                    main_group_id BIGINT,
                    channel_id BIGINT,
                    admin_group_id BIGINT,
                    welcome_message TEXT
                );
                
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS cxp_topic_id BIGINT;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS channel_forward_topic_id BIGINT;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS contest_start DATE;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS contest_end DATE;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS rules_message TEXT;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS image_gen_enabled BOOLEAN NOT NULL DEFAULT TRUE;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS app_pinned_message_id BIGINT;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS negative_users_wiped_v1 BOOLEAN NOT NULL DEFAULT FALSE;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS memory_curator_v1_done BOOLEAN NOT NULL DEFAULT FALSE;
                ALTER TABLE bot_config ADD COLUMN IF NOT EXISTS last_memory_curation_at TIMESTAMPTZ;
                
                CREATE TABLE IF NOT EXISTS users (
                    user_id BIGINT PRIMARY KEY,
                    cxp INTEGER DEFAULT 0,
                    last_message_time TIMESTAMP,
                    username VARCHAR(255),
                    is_admin BOOLEAN DEFAULT FALSE
                );
                
                ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(255);
                ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name VARCHAR(255);
                ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS is_channel_admin BOOLEAN DEFAULT FALSE;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS is_blacklisted BOOLEAN DEFAULT FALSE;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS last_steal_time TIMESTAMP;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS last_gamble_time TIMESTAMP;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS location VARCHAR(255);

                CREATE TABLE IF NOT EXISTS messages (
                    chat_id BIGINT,
                    message_id BIGINT,
                    user_id BIGINT,
                    PRIMARY KEY (chat_id, message_id)
                );
                
                CREATE TABLE IF NOT EXISTS translations (
                    chat_id BIGINT,
                    message_id BIGINT,
                    original_text TEXT,
                    lang_en TEXT,
                    lang_es TEXT,
                    lang_fr TEXT,
                    lang_pt TEXT,
                    lang_id TEXT,
                    lang_fa TEXT,
                    lang_ru TEXT,
                    lang_uk TEXT,
                    lang_tr TEXT,
                    lang_nl TEXT,
                    lang_el TEXT,
                    lang_sk TEXT,
                    lang_de TEXT,
                    lang_it TEXT,
                    lang_hi TEXT,
                    lang_da TEXT,
                    lang_ja TEXT,
                    lang_ar TEXT,
                    PRIMARY KEY (chat_id, message_id)
                );
                
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_nl TEXT;
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_el TEXT;
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_sk TEXT;
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_de TEXT;
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_it TEXT;
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_hi TEXT;
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_da TEXT;
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_ja TEXT;
                ALTER TABLE translations ADD COLUMN IF NOT EXISTS lang_ar TEXT;
                
                CREATE TABLE IF NOT EXISTS translated_messages (
                    chat_id BIGINT,
                    message_id BIGINT,
                    original_message_id BIGINT,
                    author_id BIGINT,
                    author_name TEXT,
                    PRIMARY KEY (chat_id, message_id)
                );
                
                CREATE TABLE IF NOT EXISTS user_daily_cxp (
                    user_id BIGINT,
                    date DATE,
                    cxp_gained INTEGER DEFAULT 0,
                    PRIMARY KEY (user_id, date)
                );
                
                CREATE TABLE IF NOT EXISTS channel_links (
                    channel_id BIGINT PRIMARY KEY,
                    user_id BIGINT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                
                CREATE TABLE IF NOT EXISTS questions (
                    id SERIAL PRIMARY KEY,
                    asker_id BIGINT NOT NULL,
                    asker_name VARCHAR(255),
                    question_text TEXT NOT NULL,
                    answer_text TEXT NOT NULL,
                    prize_cxp INTEGER NOT NULL,
                    guess_cost INTEGER NOT NULL,
                    collected_cxp INTEGER DEFAULT 0,
                    guess_count INTEGER DEFAULT 0,
                    status VARCHAR(32) NOT NULL DEFAULT 'queued',
                    winner_id BIGINT,
                    group_message_id BIGINT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    closed_at TIMESTAMP
                );

                ALTER TABLE questions ALTER COLUMN answer_text TYPE TEXT;

                CREATE INDEX IF NOT EXISTS idx_questions_status_id ON questions (status, id);

                CREATE TABLE IF NOT EXISTS cxp_history (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL,
                    delta_cxp INTEGER NOT NULL,
                    balance_after INTEGER NOT NULL,
                    category VARCHAR(32) NOT NULL,
                    sub_type VARCHAR(32),
                    counterparty_id BIGINT,
                    reference_id BIGINT,
                    metadata JSONB,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_cxp_history_user_time ON cxp_history (user_id, created_at);
                CREATE INDEX IF NOT EXISTS idx_cxp_history_user_cat_time ON cxp_history (user_id, category, created_at);

                CREATE TABLE IF NOT EXISTS group_chat_messages (
                    chat_id BIGINT NOT NULL,
                    message_id BIGINT NOT NULL,
                    thread_id BIGINT,
                    user_id BIGINT,
                    sender_name VARCHAR(255),
                    sender_username VARCHAR(255),
                    is_bot BOOLEAN DEFAULT FALSE,
                    reply_to_message_id BIGINT,
                    content TEXT NOT NULL,
                    media_type VARCHAR(64),
                    media_file_id TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    memory_digested BOOLEAN NOT NULL DEFAULT FALSE,
                    PRIMARY KEY (chat_id, message_id)
                );

                ALTER TABLE group_chat_messages ADD COLUMN IF NOT EXISTS media_file_id TEXT;
                ALTER TABLE group_chat_messages ADD COLUMN IF NOT EXISTS media_file_name TEXT;
                ALTER TABLE group_chat_messages ADD COLUMN IF NOT EXISTS media_mime_type VARCHAR(128);

                CREATE INDEX IF NOT EXISTS idx_gcm_chat_created_desc
                    ON group_chat_messages (chat_id, created_at DESC, message_id DESC);
                CREATE INDEX IF NOT EXISTS idx_gcm_undigested
                    ON group_chat_messages (chat_id, created_at ASC, message_id ASC)
                    WHERE memory_digested = FALSE;
                CREATE INDEX IF NOT EXISTS idx_gcm_user_created
                    ON group_chat_messages (user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_gcm_fts
                    ON group_chat_messages USING GIN (to_tsvector('simple', content));

                CREATE TABLE IF NOT EXISTS user_memory_profiles (
                    user_id BIGINT PRIMARY KEY,
                    canonical_name VARCHAR(255) NOT NULL,
                    username VARCHAR(255),
                    known_aliases JSONB DEFAULT '[]'::jsonb,
                    bio_summary TEXT DEFAULT '',
                    personality_and_style TEXT DEFAULT '',
                    interests JSONB DEFAULT '[]'::jsonb,
                    notable_facts JSONB DEFAULT '[]'::jsonb,
                    message_count INTEGER DEFAULT 0,
                    first_seen_at TIMESTAMPTZ,
                    last_seen_at TIMESTAMPTZ,
                    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
                );

                ALTER TABLE user_memory_profiles ADD COLUMN IF NOT EXISTS dossier_compiled_at TIMESTAMPTZ;
                ALTER TABLE user_memory_profiles ADD COLUMN IF NOT EXISTS dossier_dirty BOOLEAN NOT NULL DEFAULT TRUE;

                INSERT INTO bot_config (id, welcome_message, rules_message) 
                VALUES (1, 'Welcome {mention} to symm.city! 🌆\n\n📜 <b>symm.city Community Rules</b>:\n\n1. Be kind.\n2. Assume good intent.\n3. Be symmetrical.\n4. Be patient.\n5. Be <i>very</i> symmetrical.\n\nWe''re glad to have you here! 💚', '📜 <b>symm.city Community Rules</b>:\n\n1. Be kind.\n2. Assume good intent.\n3. Be symmetrical.\n4. Be patient.\n5. Be <i>very</i> symmetrical.') 
                ON CONFLICT (id) DO NOTHING;
            """
            )

            # Initialize pgvector extension and long-term memory tables
            try:
                await conn.execute("CREATE EXTENSION IF NOT EXISTS vector;")
                self.has_pgvector = True
            except Exception as e:
                logger.warning("pgvector extension unavailable, falling back to JSONB embeddings: %s", e)
                self.has_pgvector = False

            emb_col_type = "vector(768)" if self.has_pgvector else "JSONB"
            await conn.execute(
                f"""
                CREATE TABLE IF NOT EXISTS memory_documents (
                    id BIGSERIAL PRIMARY KEY,
                    scope VARCHAR(16) NOT NULL DEFAULT 'USER',
                    subject_user_id BIGINT,
                    subject_name VARCHAR(255),
                    category VARCHAR(32) NOT NULL,
                    title VARCHAR(255) NOT NULL,
                    summary TEXT NOT NULL,
                    content TEXT NOT NULL,
                    attributes JSONB DEFAULT '{{}}'::jsonb,
                    importance_score DOUBLE PRECISION DEFAULT 5.0,
                    confidence_score DOUBLE PRECISION DEFAULT 0.9,
                    source_start_msg_id BIGINT,
                    source_end_msg_id BIGINT,
                    embedding {emb_col_type},
                    last_accessed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_mem_docs_subject_cat
                    ON memory_documents (subject_user_id, category);
                CREATE INDEX IF NOT EXISTS idx_mem_docs_scope_imp
                    ON memory_documents (scope, importance_score DESC, updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_mem_docs_subject_title
                    ON memory_documents (COALESCE(subject_user_id, 0), LOWER(title));

                ALTER TABLE memory_documents ADD COLUMN IF NOT EXISTS reinforcement_count INTEGER NOT NULL DEFAULT 1;
                ALTER TABLE memory_documents ADD COLUMN IF NOT EXISTS last_reinforced_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
                ALTER TABLE memory_documents ADD COLUMN IF NOT EXISTS source_origin VARCHAR(32) NOT NULL DEFAULT 'chat';

                CREATE TABLE IF NOT EXISTS memory_keyword_index (
                    id BIGSERIAL PRIMARY KEY,
                    document_id BIGINT NOT NULL REFERENCES memory_documents(id) ON DELETE CASCADE,
                    subject_user_id BIGINT,
                    keyword_or_phrase VARCHAR(128) NOT NULL,
                    weight DOUBLE PRECISION DEFAULT 1.0,
                    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_mem_kw_phrase
                    ON memory_keyword_index (keyword_or_phrase);
                CREATE INDEX IF NOT EXISTS idx_mem_kw_doc
                    ON memory_keyword_index (document_id);
                CREATE INDEX IF NOT EXISTS idx_mem_kw_user_phrase
                    ON memory_keyword_index (subject_user_id, keyword_or_phrase);
                """
            )
            if self.has_pgvector:
                try:
                    await conn.execute(
                        """
                        CREATE INDEX IF NOT EXISTS idx_mem_docs_embedding_hnsw
                        ON memory_documents USING hnsw (embedding vector_cosine_ops);
                        """
                    )
                except Exception as e:
                    logger.warning("Could not create HNSW vector index: %s", e)

            # Initialize Symm Triad Mini App tables & seed 128-card catalog
            await conn.execute(
                """
                CREATE TABLE IF NOT EXISTS triad_cards_catalog (
                    card_key VARCHAR(64) PRIMARY KEY,
                    card_number INTEGER NOT NULL,
                    name VARCHAR(128) NOT NULL,
                    theme VARCHAR(32) NOT NULL,
                    rarity SMALLINT NOT NULL,
                    edge_top SMALLINT NOT NULL,
                    edge_right SMALLINT NOT NULL,
                    edge_bottom SMALLINT NOT NULL,
                    edge_left SMALLINT NOT NULL,
                    stat_sum SMALLINT NOT NULL,
                    symmetry_type VARCHAR(16) NOT NULL,
                    glyph VARCHAR(16) NOT NULL,
                    hue_a SMALLINT NOT NULL,
                    hue_b SMALLINT NOT NULL,
                    flavor_text TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS triad_user_cards (
                    id BIGSERIAL PRIMARY KEY,
                    owner_user_id BIGINT NOT NULL,
                    card_key VARCHAR(64) NOT NULL REFERENCES triad_cards_catalog(card_key),
                    is_foil BOOLEAN NOT NULL DEFAULT FALSE,
                    acquired_via VARCHAR(32) NOT NULL DEFAULT 'starter',
                    stolen_from_user_id BIGINT,
                    stolen_count INTEGER NOT NULL DEFAULT 0,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_triad_user_cards_owner
                    ON triad_user_cards (owner_user_id, id ASC);

                CREATE TABLE IF NOT EXISTS triad_user_stats (
                    user_id BIGINT PRIMARY KEY,
                    starter_claimed BOOLEAN NOT NULL DEFAULT FALSE,
                    deck_card_ids BIGINT[] NOT NULL DEFAULT ARRAY[]::BIGINT[],
                    pvp_wins INTEGER NOT NULL DEFAULT 0,
                    pvp_losses INTEGER NOT NULL DEFAULT 0,
                    pvp_draws INTEGER NOT NULL DEFAULT 0,
                    practice_wins INTEGER NOT NULL DEFAULT 0,
                    practice_losses INTEGER NOT NULL DEFAULT 0,
                    practice_draws INTEGER NOT NULL DEFAULT 0,
                    cards_stolen INTEGER NOT NULL DEFAULT 0,
                    cards_lost INTEGER NOT NULL DEFAULT 0,
                    packs_opened INTEGER NOT NULL DEFAULT 0,
                    vault_pity INTEGER NOT NULL DEFAULT 0,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS triad_matches (
                    id BIGSERIAL PRIMARY KEY,
                    mode VARCHAR(16) NOT NULL DEFAULT 'pvp',
                    npc_difficulty VARCHAR(16),
                    challenger_id BIGINT NOT NULL,
                    challenger_name VARCHAR(255) NOT NULL,
                    opponent_id BIGINT,
                    opponent_name VARCHAR(255),
                    target_opponent_id BIGINT,
                    status VARCHAR(24) NOT NULL DEFAULT 'open',
                    anomaly VARCHAR(32) NOT NULL,
                    match_state JSONB NOT NULL DEFAULT '{}'::jsonb,
                    winner_id BIGINT,
                    is_draw BOOLEAN NOT NULL DEFAULT FALSE,
                    stolen_card_instance_id BIGINT,
                    stolen_card_key VARCHAR(64),
                    challenger_cxp_delta INTEGER NOT NULL DEFAULT 0,
                    opponent_cxp_delta INTEGER NOT NULL DEFAULT 0,
                    group_message_id BIGINT,
                    group_thread_id BIGINT,
                    claim_deadline_at TIMESTAMPTZ,
                    turn_deadline_at TIMESTAMPTZ,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    completed_at TIMESTAMPTZ
                );

                CREATE INDEX IF NOT EXISTS idx_triad_matches_status
                    ON triad_matches (status, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_triad_matches_players
                    ON triad_matches (challenger_id, opponent_id, status);

                CREATE TABLE IF NOT EXISTS clicker_user_state (
                    user_id BIGINT PRIMARY KEY,
                    click_level SMALLINT NOT NULL DEFAULT 0,
                    auto_level SMALLINT NOT NULL DEFAULT 0,
                    bank_level SMALLINT NOT NULL DEFAULT 0,
                    luck_level SMALLINT NOT NULL DEFAULT 0,
                    capacitor_level SMALLINT NOT NULL DEFAULT 0,
                    energy DOUBLE PRECISION NOT NULL DEFAULT 250.0,
                    last_energy_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    bank_carry DOUBLE PRECISION NOT NULL DEFAULT 0.0,
                    last_bank_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    last_tap_sync_at TIMESTAMPTZ,
                    last_orb_at TIMESTAMPTZ,
                    daily_uncharged_date DATE NOT NULL DEFAULT CURRENT_DATE,
                    daily_uncharged_taps INTEGER NOT NULL DEFAULT 0,
                    total_taps BIGINT NOT NULL DEFAULT 0,
                    total_crits BIGINT NOT NULL DEFAULT 0,
                    total_orbs BIGINT NOT NULL DEFAULT 0,
                    total_tap_cxp BIGINT NOT NULL DEFAULT 0,
                    total_bank_cxp BIGINT NOT NULL DEFAULT 0,
                    total_spent_cxp BIGINT NOT NULL DEFAULT 0,
                    equipped_colorway VARCHAR(48) NOT NULL DEFAULT 'classic_red',
                    unlocked_colorways TEXT[] NOT NULL DEFAULT ARRAY['classic_red']::TEXT[],
                    equipped_particle VARCHAR(48) NOT NULL DEFAULT 'classic_glitter',
                    unlocked_particles TEXT[] NOT NULL DEFAULT ARRAY['classic_glitter']::TEXT[],
                    equipped_sfx VARCHAR(48) NOT NULL DEFAULT 'arcade_pop',
                    unlocked_sfx TEXT[] NOT NULL DEFAULT ARRAY['arcade_pop']::TEXT[],
                    equipped_title VARCHAR(48) NOT NULL DEFAULT 'big_dumb_button',
                    unlocked_titles TEXT[] NOT NULL DEFAULT ARRAY['tap_for_cxp', 'big_dumb_button']::TEXT[],
                    claimed_milestones TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_clicker_total_taps
                    ON clicker_user_state (total_taps DESC);

                CREATE TABLE IF NOT EXISTS slots_user_state (
                    user_id BIGINT PRIMARY KEY,
                    spins INTEGER NOT NULL DEFAULT 30,
                    last_regen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    regen_level SMALLINT NOT NULL DEFAULT 0,
                    bank_level SMALLINT NOT NULL DEFAULT 0,
                    juice_level SMALLINT NOT NULL DEFAULT 0,
                    luck_level SMALLINT NOT NULL DEFAULT 0,
                    raid_level SMALLINT NOT NULL DEFAULT 0,
                    hype_points INTEGER NOT NULL DEFAULT 0,
                    hype_stage INTEGER NOT NULL DEFAULT 0,
                    pending_raid JSONB,
                    daily_drop_date DATE,
                    equipped_skin VARCHAR(48) NOT NULL DEFAULT 'vegas_gold',
                    unlocked_skins TEXT[] NOT NULL DEFAULT ARRAY['vegas_gold']::TEXT[],
                    claimed_milestones TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
                    total_pulls BIGINT NOT NULL DEFAULT 0,
                    total_spins_spent BIGINT NOT NULL DEFAULT 0,
                    total_wins BIGINT NOT NULL DEFAULT 0,
                    total_jackpots INTEGER NOT NULL DEFAULT 0,
                    total_raids INTEGER NOT NULL DEFAULT 0,
                    biggest_win_cxp BIGINT NOT NULL DEFAULT 0,
                    total_won_cxp BIGINT NOT NULL DEFAULT 0,
                    total_spent_cxp BIGINT NOT NULL DEFAULT 0,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_slots_total_won
                    ON slots_user_state (total_won_cxp DESC, biggest_win_cxp DESC);

                ALTER TABLE triad_cards_catalog ADD COLUMN IF NOT EXISTS series SMALLINT NOT NULL DEFAULT 1;

                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS story_wins INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS story_losses INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS cards_scrapped INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS cards_fused INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS bluesky_pity INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS equipped_board_skin VARCHAR(48) NOT NULL DEFAULT 'obsidian_nexus';
                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS unlocked_board_skins TEXT[] NOT NULL DEFAULT ARRAY['obsidian_nexus']::TEXT[];
                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS equipped_deck_color VARCHAR(48) NOT NULL DEFAULT 'cyber_cyan';
                ALTER TABLE triad_user_stats ADD COLUMN IF NOT EXISTS unlocked_deck_colors TEXT[] NOT NULL DEFAULT ARRAY['cyber_cyan']::TEXT[];

                ALTER TABLE triad_matches ADD COLUMN IF NOT EXISTS story_stage_key VARCHAR(48);

                CREATE TABLE IF NOT EXISTS triad_story_progress (
                    user_id BIGINT NOT NULL,
                    stage_key VARCHAR(48) NOT NULL,
                    chapter_num SMALLINT NOT NULL,
                    stage_num SMALLINT NOT NULL,
                    wins INTEGER NOT NULL DEFAULT 0,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    best_margin SMALLINT NOT NULL DEFAULT 0,
                    first_cleared_at TIMESTAMPTZ,
                    last_played_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (user_id, stage_key)
                );

                CREATE TABLE IF NOT EXISTS triad_story_chapter_claims (
                    user_id BIGINT NOT NULL,
                    chapter_num SMALLINT NOT NULL,
                    play_bonus_claimed BOOLEAN NOT NULL DEFAULT FALSE,
                    clear_bonus_claimed BOOLEAN NOT NULL DEFAULT FALSE,
                    granted_card_keys TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (user_id, chapter_num)
                );

                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS last_bet_cxp INTEGER NOT NULL DEFAULT 100;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS biggest_bet_cxp INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS max_multi_used SMALLINT NOT NULL DEFAULT 1;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS selected_profile VARCHAR(16) NOT NULL DEFAULT 'arcade';
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS dry_streak_pts INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS bonus_spins_left SMALLINT NOT NULL DEFAULT 0;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS bonus_mult SMALLINT NOT NULL DEFAULT 1;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS bonus_spin_multi SMALLINT NOT NULL DEFAULT 1;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS bonus_extra_granted SMALLINT NOT NULL DEFAULT 0;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS pending_double_up JSONB;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS total_fever_rounds INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS total_double_wins INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS total_rare_drops INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS equipped_reel_theme VARCHAR(48) NOT NULL DEFAULT 'arcade_gloss';
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS unlocked_reel_themes TEXT[] NOT NULL DEFAULT ARRAY['arcade_gloss']::TEXT[];
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS equipped_sfx VARCHAR(48) NOT NULL DEFAULT 'arcade_synth';
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS unlocked_sfx TEXT[] NOT NULL DEFAULT ARRAY['arcade_synth']::TEXT[];
                ALTER TABLE slots_user_state ADD COLUMN IF NOT EXISTS radar_level SMALLINT NOT NULL DEFAULT 0;

                CREATE TABLE IF NOT EXISTS slots_progressive_pool (
                    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
                    pot_cxp BIGINT NOT NULL DEFAULT 5000,
                    seed_cxp BIGINT NOT NULL DEFAULT 5000,
                    total_contributed_cxp BIGINT NOT NULL DEFAULT 0,
                    total_popped_count INTEGER NOT NULL DEFAULT 0,
                    last_winner_user_id BIGINT,
                    last_winner_name VARCHAR(128),
                    last_won_cxp BIGINT NOT NULL DEFAULT 0,
                    last_won_at TIMESTAMPTZ,
                    hot_hour_until TIMESTAMPTZ,
                    hot_hour_triggered_by_id BIGINT,
                    hot_hour_triggered_by_name VARCHAR(128),
                    hot_hour_announced_at TIMESTAMPTZ,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                INSERT INTO slots_progressive_pool (id, pot_cxp, seed_cxp)
                VALUES (1, 5000, 5000)
                ON CONFLICT (id) DO NOTHING;

                ALTER TABLE clicker_user_state ADD COLUMN IF NOT EXISTS daily_charged_taps INTEGER NOT NULL DEFAULT 0;

                CREATE TABLE IF NOT EXISTS steal_user_state (
                    user_id BIGINT PRIMARY KEY,
                    max_steal_level SMALLINT NOT NULL DEFAULT 0,
                    min_steal_level SMALLINT NOT NULL DEFAULT 0,
                    cooldown_level SMALLINT NOT NULL DEFAULT 0,
                    single_shields INTEGER NOT NULL DEFAULT 0,
                    traps INTEGER NOT NULL DEFAULT 0,
                    half_shield_until TIMESTAMPTZ,
                    steals_succeeded INTEGER NOT NULL DEFAULT 0,
                    steals_failed INTEGER NOT NULL DEFAULT 0,
                    targeted_steals INTEGER NOT NULL DEFAULT 0,
                    total_stolen_cxp BIGINT NOT NULL DEFAULT 0,
                    total_lost_to_thieves_cxp BIGINT NOT NULL DEFAULT 0,
                    shields_triggered INTEGER NOT NULL DEFAULT 0,
                    half_shields_triggered INTEGER NOT NULL DEFAULT 0,
                    traps_triggered INTEGER NOT NULL DEFAULT 0,
                    trap_reversed_cxp BIGINT NOT NULL DEFAULT 0,
                    total_spent_upgrades_cxp BIGINT NOT NULL DEFAULT 0,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_steal_total_stolen
                    ON steal_user_state (total_stolen_cxp DESC, steals_succeeded DESC);

                CREATE TABLE IF NOT EXISTS user_curios (
                    id BIGSERIAL PRIMARY KEY,
                    owner_user_id BIGINT NOT NULL,
                    curio_key VARCHAR(64) NOT NULL,
                    color_variant VARCHAR(32) NOT NULL DEFAULT 'symm_lime',
                    purchased_by_user_id BIGINT NOT NULL,
                    gifted_by_user_id BIGINT,
                    gift_message VARCHAR(180),
                    cost_cxp INTEGER NOT NULL DEFAULT 0,
                    acquired_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    gifted_at TIMESTAMPTZ
                );

                CREATE INDEX IF NOT EXISTS idx_user_curios_owner
                    ON user_curios (owner_user_id, acquired_at DESC);
                CREATE INDEX IF NOT EXISTS idx_user_curios_gifter
                    ON user_curios (gifted_by_user_id, gifted_at DESC);

                CREATE TABLE IF NOT EXISTS user_activity_counters (
                    user_id BIGINT NOT NULL,
                    counter_key VARCHAR(64) NOT NULL,
                    val BIGINT NOT NULL DEFAULT 0,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (user_id, counter_key)
                );

                CREATE TABLE IF NOT EXISTS user_achievements (
                    user_id BIGINT NOT NULL,
                    achievement_key VARCHAR(64) NOT NULL,
                    reward_cxp INTEGER NOT NULL DEFAULT 0,
                    unlocked_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (user_id, achievement_key)
                );

                CREATE INDEX IF NOT EXISTS idx_user_achievements_unlocked
                    ON user_achievements (unlocked_at DESC);

                CREATE TABLE IF NOT EXISTS mini_app_activity_log (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT,
                    actor_name VARCHAR(255),
                    target_user_id BIGINT,
                    target_name VARCHAR(255),
                    domain VARCHAR(32) NOT NULL,
                    event_type VARCHAR(48) NOT NULL,
                    summary TEXT NOT NULL,
                    metadata JSONB DEFAULT '{}'::jsonb,
                    importance SMALLINT NOT NULL DEFAULT 3,
                    memory_digested BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_miniapp_log_created
                    ON mini_app_activity_log (created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_miniapp_log_user
                    ON mini_app_activity_log (user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_miniapp_log_target
                    ON mini_app_activity_log (target_user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_miniapp_log_undigested
                    ON mini_app_activity_log (created_at ASC, id ASC)
                    WHERE memory_digested = FALSE;

                ALTER TABLE questions ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
                ALTER TABLE questions ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
                ALTER TABLE questions ADD COLUMN IF NOT EXISTS winner_name VARCHAR(255);
                ALTER TABLE questions ADD COLUMN IF NOT EXISTS winning_answer TEXT;

                UPDATE questions
                SET activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP),
                    expires_at = COALESCE(expires_at, CURRENT_TIMESTAMP + INTERVAL '24 hours')
                WHERE status = 'active' AND (activated_at IS NULL OR expires_at IS NULL);

                ALTER TABLE users ADD COLUMN IF NOT EXISTS equipped_app_theme VARCHAR(40) NOT NULL DEFAULT 'cyber_nexus';
                ALTER TABLE users ADD COLUMN IF NOT EXISTS unlocked_app_themes TEXT[] NOT NULL DEFAULT ARRAY['cyber_nexus']::TEXT[];
                ALTER TABLE users ADD COLUMN IF NOT EXISTS equipped_app_bg VARCHAR(40) NOT NULL DEFAULT 'cyber_skyline';
                ALTER TABLE users ADD COLUMN IF NOT EXISTS unlocked_app_bgs TEXT[] NOT NULL DEFAULT ARRAY['cyber_skyline']::TEXT[];
                ALTER TABLE users ADD COLUMN IF NOT EXISTS equipped_title VARCHAR(40);
                ALTER TABLE users ADD COLUMN IF NOT EXISTS unlocked_titles TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

                CREATE TABLE IF NOT EXISTS build_cities (
                    user_id BIGINT PRIMARY KEY,
                    city_name VARCHAR(48) NOT NULL DEFAULT 'Neon District',
                    grid_json JSONB NOT NULL DEFAULT '[]'::jsonb,
                    alloy DOUBLE PRECISION NOT NULL DEFAULT 260,
                    vault_cxp DOUBLE PRECISION NOT NULL DEFAULT 0,
                    last_tick_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    drones_json JSONB NOT NULL DEFAULT '{"scout": 2, "emp": 0, "siege": 0}'::jsonb,
                    upgrades_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                    equipped_biome VARCHAR(40) NOT NULL DEFAULT 'neon_asphalt',
                    unlocked_biomes TEXT[] NOT NULL DEFAULT ARRAY['neon_asphalt']::TEXT[],
                    equipped_core VARCHAR(40) NOT NULL DEFAULT 'emerald_crystal',
                    unlocked_cores TEXT[] NOT NULL DEFAULT ARRAY['emerald_crystal']::TEXT[],
                    shield_until TIMESTAMPTZ,
                    last_raid_at TIMESTAMPTZ,
                    raid_wins INTEGER NOT NULL DEFAULT 0,
                    raid_losses INTEGER NOT NULL DEFAULT 0,
                    defenses_won INTEGER NOT NULL DEFAULT 0,
                    total_cxp_harvested BIGINT NOT NULL DEFAULT 0,
                    total_cxp_looted BIGINT NOT NULL DEFAULT 0,
                    prosperity_score INTEGER NOT NULL DEFAULT 0,
                    symmetry_pct INTEGER NOT NULL DEFAULT 100,
                    district_level INTEGER NOT NULL DEFAULT 1,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_build_cities_prosperity
                    ON build_cities (prosperity_score DESC, total_cxp_harvested DESC);

                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS data_pts DOUBLE PRECISION NOT NULL DEFAULT 120;
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS plasma DOUBLE PRECISION NOT NULL DEFAULT 90;
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS researched_json JSONB NOT NULL DEFAULT '[]'::jsonb;
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS projects_json JSONB NOT NULL DEFAULT '{}'::jsonb;
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS surge_until TIMESTAMPTZ;

                CREATE TABLE IF NOT EXISTS build_raids (
                    id BIGSERIAL PRIMARY KEY,
                    attacker_id BIGINT NOT NULL,
                    defender_id BIGINT NOT NULL,
                    attacker_power INTEGER NOT NULL DEFAULT 0,
                    defender_power INTEGER NOT NULL DEFAULT 0,
                    attacker_won BOOLEAN NOT NULL DEFAULT FALSE,
                    cxp_looted INTEGER NOT NULL DEFAULT 0,
                    victory_bonus_cxp INTEGER NOT NULL DEFAULT 0,
                    alloy_looted INTEGER NOT NULL DEFAULT 0,
                    salvage_alloy INTEGER NOT NULL DEFAULT 0,
                    drones_lost_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                    waves_json JSONB NOT NULL DEFAULT '[]'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_build_raids_participants
                    ON build_raids (created_at DESC, attacker_id, defender_id);

                -- One-time reset of legacy single-grid Build v1 cities when upgrading to Districts v2 Metropolis
                DO $$
                BEGIN
                    IF NOT EXISTS (
                        SELECT 1
                        FROM information_schema.columns
                        WHERE table_schema = current_schema()
                          AND table_name = 'build_cities'
                          AND column_name = 'metropolis_v2_json'
                    ) THEN
                        TRUNCATE TABLE build_cities, build_raids RESTART IDENTITY;
                    END IF;
                END $$;

                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS metropolis_v2_json JSONB;
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS fuel DOUBLE PRECISION NOT NULL DEFAULT 120;
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS ordinance VARCHAR(32) NOT NULL DEFAULT 'balanced';
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS budget_json JSONB NOT NULL DEFAULT '{"utilities": 2, "welfare": 2, "research": 1, "defense": 1}'::jsonb;
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS petitions_json JSONB NOT NULL DEFAULT '[]'::jsonb;
                ALTER TABLE build_cities ADD COLUMN IF NOT EXISTS buffs_json JSONB NOT NULL DEFAULT '{}'::jsonb;
                ALTER TABLE build_raids ADD COLUMN IF NOT EXISTS district_slot SMALLINT NOT NULL DEFAULT 4;
                ALTER TABLE build_raids ADD COLUMN IF NOT EXISTS replay_json JSONB NOT NULL DEFAULT '{}'::jsonb;

                CREATE TABLE IF NOT EXISTS stripe_donations (
                    session_id VARCHAR(128) PRIMARY KEY,
                    user_id BIGINT NOT NULL,
                    amount_usd INTEGER NOT NULL,
                    cxp_reward INTEGER NOT NULL,
                    status VARCHAR(24) NOT NULL DEFAULT 'pending',
                    livemode BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    completed_at TIMESTAMPTZ
                );

                CREATE INDEX IF NOT EXISTS idx_stripe_donations_user
                    ON stripe_donations (user_id, created_at DESC);

                CREATE TABLE IF NOT EXISTS reaction_grants (
                    chat_id BIGINT NOT NULL,
                    message_id BIGINT NOT NULL,
                    reactor_id BIGINT NOT NULL,
                    emoji VARCHAR(32) NOT NULL,
                    author_id BIGINT NOT NULL,
                    delta_cxp INTEGER NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (chat_id, message_id, reactor_id, emoji)
                );
                """
            )
            await self._sync_triad_catalog(conn)
            already_wiped = await conn.fetchval(
                "SELECT COALESCE(negative_users_wiped_v1, FALSE) FROM bot_config WHERE id = 1"
            )
            if not already_wiped:
                wiped_info = await self.wipe_negative_cxp_users(conn=conn)
                await conn.execute(
                    "UPDATE bot_config SET negative_users_wiped_v1 = TRUE WHERE id = 1"
                )
                self._config_cache = None
                logger.info("One-time negative CXP user wipe executed: %s", wiped_info)

    async def wipe_negative_cxp_users(self, conn=None) -> dict:
        """
        Completely purge all users with negative CXP balances (`cxp < 0`) from the CXP database
        and associated user/game tables.
        """
        async def _run(c) -> dict:
            neg_rows = await c.fetch(
                "SELECT user_id, username, display_name, cxp FROM users WHERE cxp < 0"
            )
            neg_ids = [int(r["user_id"]) for r in neg_rows]
            if not neg_ids:
                return {"wiped_count": 0, "wiped_user_ids": []}

            await c.execute("DELETE FROM user_daily_cxp WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM cxp_history WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute(
                "UPDATE cxp_history SET counterparty_id = NULL WHERE counterparty_id = ANY($1::bigint[])",
                neg_ids,
            )
            await c.execute("DELETE FROM messages WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM triad_user_cards WHERE owner_user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM triad_user_stats WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM triad_story_progress WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM triad_story_chapter_claims WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM clicker_user_state WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM slots_user_state WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM steal_user_state WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM user_curios WHERE owner_user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM user_achievements WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM user_activity_counters WHERE user_id = ANY($1::bigint[])", neg_ids)
            await c.execute("DELETE FROM users WHERE user_id = ANY($1::bigint[])", neg_ids)
            return {
                "wiped_count": len(neg_ids),
                "wiped_user_ids": neg_ids,
            }

        if conn is not None:
            return await _run(conn)
        if not self.pool:
            return {"wiped_count": 0, "wiped_user_ids": []}
        async with self.pool.acquire() as c:
            async with c.transaction():
                return await _run(c)

    async def increment_activity_counter(
        self,
        user_id: int,
        counter_key: str,
        delta: int = 1,
        *,
        conn=None,
    ) -> int:
        if not user_id or user_id <= 0 or delta == 0:
            return 0
        sql = """
            INSERT INTO user_activity_counters (user_id, counter_key, val, updated_at)
            VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
            ON CONFLICT (user_id, counter_key) DO UPDATE
            SET val = user_activity_counters.val + EXCLUDED.val,
                updated_at = CURRENT_TIMESTAMP
            RETURNING val
        """
        if conn is not None:
            val = await conn.fetchval(sql, int(user_id), counter_key[:64], int(delta))
            return int(val or 0)
        if not self.pool:
            return 0
        try:
            async with self.pool.acquire() as c:
                val = await c.fetchval(sql, int(user_id), counter_key[:64], int(delta))
                return int(val or 0)
        except Exception as exc:
            logger.debug("increment_activity_counter skipped (%s): %s", counter_key, exc)
            return 0

    async def log_mini_app_activity(
        self,
        *,
        domain: str,
        event_type: str,
        summary: str,
        user_id: int | None = None,
        actor_name: str | None = None,
        target_user_id: int | None = None,
        target_name: str | None = None,
        metadata: dict | None = None,
        importance: int = 3,
        conn=None,
    ) -> int | None:
        sql = """
            INSERT INTO mini_app_activity_log (
                user_id, actor_name, target_user_id, target_name,
                domain, event_type, summary, metadata, importance
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
            RETURNING id
        """
        meta_json = json.dumps(metadata or {}, default=str)
        args = (
            int(user_id) if user_id else None,
            (actor_name or "")[:255] or None,
            int(target_user_id) if target_user_id else None,
            (target_name or "")[:255] or None,
            domain[:32],
            event_type[:48],
            summary[:1000],
            meta_json,
            max(1, min(10, int(importance))),
        )
        try:
            if conn is not None:
                rid = await conn.fetchval(sql, *args)
            elif self.pool:
                async with self.pool.acquire() as c:
                    rid = await c.fetchval(sql, *args)
            else:
                return None
            if importance >= 4:
                try:
                    from memory_engine import memory_engine
                    memory_engine.notify_new_message()
                except Exception:
                    pass
            return int(rid) if rid else None
        except Exception as exc:
            logger.debug("log_mini_app_activity skipped: %s", exc)
            return None

    async def get_recent_mini_app_activities(
        self,
        *,
        limit: int = 25,
        user_id: int | None = None,
        domain: str | None = None,
    ) -> list[dict]:
        if not self.pool:
            return []
        lim = max(1, min(100, int(limit)))
        async with self.pool.acquire() as conn:
            if user_id and domain:
                rows = await conn.fetch(
                    """
                    SELECT * FROM mini_app_activity_log
                    WHERE (user_id = $1 OR target_user_id = $1) AND domain = $2
                    ORDER BY created_at DESC, id DESC
                    LIMIT $3
                    """,
                    int(user_id),
                    domain,
                    lim,
                )
            elif user_id:
                rows = await conn.fetch(
                    """
                    SELECT * FROM mini_app_activity_log
                    WHERE (user_id = $1 OR target_user_id = $1)
                    ORDER BY created_at DESC, id DESC
                    LIMIT $2
                    """,
                    int(user_id),
                    lim,
                )
            elif domain:
                rows = await conn.fetch(
                    """
                    SELECT * FROM mini_app_activity_log
                    WHERE domain = $1
                    ORDER BY created_at DESC, id DESC
                    LIMIT $2
                    """,
                    domain,
                    lim,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT * FROM mini_app_activity_log
                    ORDER BY created_at DESC, id DESC
                    LIMIT $1
                    """,
                    lim,
                )
            return [dict(r) for r in rows]

    async def count_undigested_mini_app_activities(self) -> dict:
        if not self.pool:
            return {"count": 0, "oldest_ts": None}
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT COUNT(*) AS cnt, MIN(created_at) AS oldest_ts
                FROM mini_app_activity_log
                WHERE memory_digested = FALSE AND importance >= 4
                """
            )
            return {
                "count": int(row["cnt"] or 0) if row else 0,
                "oldest_ts": row["oldest_ts"] if row else None,
            }

    async def get_undigested_mini_app_activity_batch(
        self, limit: int = 50, *, batch_size: int | None = None
    ) -> list[dict]:
        if not self.pool:
            return []
        eff_lim = batch_size if batch_size is not None else limit
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT * FROM mini_app_activity_log
                WHERE memory_digested = FALSE AND importance >= 4
                ORDER BY created_at ASC, id ASC
                LIMIT $1
                """,
                max(1, min(120, int(eff_lim))),
            )
            return [dict(r) for r in rows]

    async def mark_mini_app_activities_digested(self, ids: list[int]) -> None:
        if not self.pool or not ids:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                "UPDATE mini_app_activity_log SET memory_digested = TRUE WHERE id = ANY($1::bigint[])",
                [int(x) for x in ids],
            )

    async def execute_readonly_query(self, sql: str, max_rows: int = 50) -> dict:
        """
        Execute a strictly read-only SQL `SELECT` / `WITH ... SELECT` query across public tables
        inside a PostgreSQL `READ ONLY` transaction with a 3-second statement timeout.
        Cannot mutate any table, sequence, or database state under any circumstance.
        """
        if not self.pool:
            return {"ok": False, "error": "Database unavailable."}
        import re as _re

        cleaned = (sql or "").strip()
        # Strip leading/inline SQL comments safely for prefix & semicolon checks
        no_comments = _re.sub(r"--[^\n]*", " ", cleaned)
        no_comments = _re.sub(r"/\*.*?\*/", " ", no_comments, flags=_re.DOTALL).strip()
        if no_comments.endswith(";"):
            no_comments = no_comments[:-1].strip()
        if not no_comments:
            return {"ok": False, "error": "Empty SQL query."}
        if ";" in no_comments:
            return {"ok": False, "error": "Only a single read-only SELECT statement is allowed."}
        if not _re.match(r"^(?:SELECT|WITH)\b", no_comments, flags=_re.IGNORECASE):
            return {"ok": False, "error": "Only SELECT or WITH ... SELECT queries are allowed."}

        forbidden = _re.search(
            r"\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|CALL|DO|EXECUTE|PREPARE|DEALLOCATE|SET|RESET|LOCK|VACUUM|ANALYZE|REINDEX|CLUSTER|REFRESH|COMMENT|SECURITY|PG_SLEEP|PG_TERMINATE_BACKEND|PG_CANCEL_BACKEND|LO_IMPORT|LO_EXPORT)\b",
            no_comments,
            flags=_re.IGNORECASE,
        )
        if forbidden:
            return {
                "ok": False,
                "error": f"Forbidden keyword '{forbidden.group(0)}' in read-only query.",
            }
        if _re.search(r"\banswer_text\b", no_comments, flags=_re.IGNORECASE):
            return {
                "ok": False,
                "error": "Direct selection of `questions.answer_text` is restricted to prevent spoiling active trivia; query other `questions` columns instead.",
            }

        cap = max(1, min(100, int(max_rows)))
        wrapped_sql = f"SELECT * FROM ({no_comments}) AS _ro_q LIMIT {cap}"

        async with self.pool.acquire() as conn:
            tx = conn.transaction(readonly=True)
            await tx.start()
            try:
                await conn.execute("SET LOCAL statement_timeout = '3000ms'")
                rows = await conn.fetch(wrapped_sql)
                serialized: list[dict] = []
                for r in rows:
                    item: dict = {}
                    for k, v in dict(r).items():
                        if k == "embedding":
                            item[k] = "<768d_vector>" if v is not None else None
                        elif isinstance(v, datetime):
                            item[k] = v.astimezone(timezone.utc).isoformat()
                        elif isinstance(v, (bytes, bytearray)):
                            item[k] = f"<{len(v)} bytes>"
                        else:
                            s_val = v
                            if isinstance(s_val, str) and len(s_val) > 500:
                                s_val = s_val[:497] + "..."
                            item[k] = s_val
                    serialized.append(item)
                return {
                    "ok": True,
                    "row_count": len(serialized),
                    "truncated": len(serialized) >= cap,
                    "rows": serialized,
                }
            except Exception as exc:
                return {"ok": False, "error": str(exc)}
            finally:
                await tx.rollback()

    async def update_user_steal_time(self, user_id: int):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO users (user_id, last_steal_time)
                VALUES ($1, CURRENT_TIMESTAMP)
                ON CONFLICT (user_id) DO UPDATE
                SET last_steal_time = CURRENT_TIMESTAMP
                """,
                user_id,
            )

    async def get_config(self):
        if not self.pool:
            return None
        if self._config_cache and time.time() - self._config_cache_time < 60:
            return self._config_cache

        async with self.pool.acquire() as conn:
            config = await conn.fetchrow("SELECT * FROM bot_config WHERE id = 1")
            self._config_cache = config
            self._config_cache_time = time.time()
            return config

    async def update_config(self, **kwargs):
        if not self.pool:
            logger.error("update_config returning False because self.pool is None")
            return False

        valid_keys = {
            "main_group_id",
            "channel_id",
            "admin_group_id",
            "welcome_message",
            "rules_message",
            "cxp_topic_id",
            "channel_forward_topic_id",
            "contest_start",
            "contest_end",
            "image_gen_enabled",
            "app_pinned_message_id",
        }
        updates = []
        values = []

        for k, v in kwargs.items():
            if k in valid_keys:
                values.append(v)
                updates.append(f"{k} = ${len(values)}")
            else:
                logger.warning(f"update_config ignoring invalid key: {k}")

        if not updates:
            logger.error(
                f"update_config returning False because updates is empty. kwargs: {kwargs}"
            )
            return False

        set_clause = ", ".join(updates)
        query = f"UPDATE bot_config SET {set_clause} WHERE id = 1"
        logger.info(f"update_config executing: {query} with values: {values}")

        try:
            async with self.pool.acquire() as conn:
                result = await conn.execute(query, *values)
                logger.info(f"update_config execute result: {result}")
                if result == "UPDATE 0":
                    raise Exception("Database configuration row id=1 is missing.")
                self._config_cache = None
                return True
        except Exception as e:
            logger.error(f"update_config encountered an unexpected error: {e}")
            raise

    async def get_user(self, user_id):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            user = await conn.fetchrow(
                "SELECT * FROM users WHERE user_id = $1", user_id
            )
            if not user:
                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    user_id,
                )
                user = await conn.fetchrow(
                    "SELECT * FROM users WHERE user_id = $1", user_id
                )
            return user

    async def get_user_by_username(self, username: str):
        if not self.pool:
            return None
        # remove @ if present and strip whitespace
        clean = username.lstrip("@").strip()
        if not clean:
            return None
        async with self.pool.acquire() as conn:
            return await conn.fetchrow(
                """
                SELECT * FROM users 
                WHERE username ILIKE $1 
                   OR username ILIKE ('@' || $1)
                   OR display_name ILIKE $1
                   OR display_name ILIKE ('%' || $1 || '%')
                ORDER BY (username ILIKE $1) DESC, (username ILIKE ('@' || $1)) DESC, (display_name ILIKE $1) DESC
                LIMIT 1
                """,
                clean,
            )

    async def get_random_user(self, exclude_user_id: int):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            return await conn.fetchrow(
                """
                SELECT u.* FROM users u
                LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
                WHERE u.user_id != $1
                  AND u.user_id > 0
                  AND u.user_id NOT IN (777000, 136817688, 1087968824)
                  AND cl.channel_id IS NULL
                  AND u.cxp >= 1
                ORDER BY RANDOM()
                LIMIT 1
                """,
                exclude_user_id,
            )

    async def update_user_username(self, user_id: int, username: str):
        if not self.pool or not username:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO users (user_id, username)
                VALUES ($1, $2)
                ON CONFLICT (user_id) DO UPDATE
                SET username = $2
                """,
                user_id,
                username,
            )

    async def update_user_display_name(
        self, user_id: int, display_name: str, username: str = None
    ):
        if not self.pool or not display_name:
            return
        async with self.pool.acquire() as conn:
            if username:
                await conn.execute(
                    """
                    INSERT INTO users (user_id, display_name, username)
                    VALUES ($1, $2, $3)
                    ON CONFLICT (user_id) DO UPDATE
                    SET display_name = $2, username = $3
                    """,
                    user_id,
                    display_name,
                    username,
                )
            else:
                await conn.execute(
                    """
                    INSERT INTO users (user_id, display_name)
                    VALUES ($1, $2)
                    ON CONFLICT (user_id) DO UPDATE
                    SET display_name = $2
                    """,
                    user_id,
                    display_name,
                )

    async def get_user_location(self, user_id: int):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            return await conn.fetchval(
                "SELECT location FROM users WHERE user_id = $1", user_id
            )

    async def update_user_location(self, user_id: int, location: str):
        if not self.pool or not location:
            return
        # Basic input validation, ensuring it's not too long
        location = location[:255]
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO users (user_id, location)
                VALUES ($1, $2)
                ON CONFLICT (user_id) DO UPDATE
                SET location = $2
                """,
                user_id,
                location,
            )

    async def update_user_admin_status(self, user_id: int, is_admin: bool):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO users (user_id, is_admin)
                VALUES ($1, $2)
                ON CONFLICT (user_id) DO UPDATE
                SET is_admin = $2
                """,
                user_id,
                is_admin,
            )

    async def get_admin_users(self):
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            return await conn.fetch("SELECT * FROM users WHERE is_admin = TRUE")

    async def update_user_channel_admin_status(self, user_id: int, is_channel_admin: bool):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO users (user_id, is_channel_admin)
                VALUES ($1, $2)
                ON CONFLICT (user_id) DO UPDATE
                SET is_channel_admin = $2
                """,
                user_id,
                is_channel_admin,
            )

    async def get_channel_admins(self):
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            return await conn.fetch("SELECT * FROM users WHERE is_channel_admin = TRUE")

    async def update_user_blacklist_status(self, user_id: int, is_blacklisted: bool):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO users (user_id, is_blacklisted)
                VALUES ($1, $2)
                ON CONFLICT (user_id) DO UPDATE
                SET is_blacklisted = $2
                """,
                user_id,
                is_blacklisted,
            )

    async def get_blacklisted_users(self):
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            return await conn.fetch("SELECT * FROM users WHERE is_blacklisted = TRUE")

    async def _record_cxp_history_in_tx(
        self,
        conn,
        user_id: int,
        delta_cxp: int,
        balance_after: int,
        category: str,
        sub_type: str | None = None,
        counterparty_id: int | None = None,
        reference_id: int | None = None,
        metadata: dict | None = None,
    ):
        meta_json = json.dumps(metadata) if metadata is not None else None
        await conn.execute(
            """
            INSERT INTO cxp_history (
                user_id, delta_cxp, balance_after, category, sub_type,
                counterparty_id, reference_id, metadata
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
            """,
            user_id,
            delta_cxp,
            balance_after,
            category,
            sub_type,
            counterparty_id,
            reference_id,
            meta_json,
        )

    async def update_user_cxp(
        self,
        user_id,
        delta_cxp,
        update_timestamp=False,
        category: str = "other",
        sub_type: str | None = None,
        counterparty_id: int | None = None,
        reference_id: int | None = None,
        metadata: dict | None = None,
    ):
        if not self.pool:
            return False
        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                old_row = await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", user_id
                )
                old_cxp = int(old_row["cxp"] or 0) if old_row else 0
                target_init = max(0, int(delta_cxp))
                if update_timestamp:
                    new_cxp = await conn.fetchval(
                        """
                        INSERT INTO users (user_id, cxp, last_message_time)
                        VALUES ($1, $2, CURRENT_TIMESTAMP)
                        ON CONFLICT (user_id) DO UPDATE
                        SET cxp = GREATEST(0, users.cxp + $3), last_message_time = CURRENT_TIMESTAMP
                        RETURNING cxp
                        """,
                        user_id,
                        target_init,
                        int(delta_cxp),
                    )
                else:
                    new_cxp = await conn.fetchval(
                        """
                        INSERT INTO users (user_id, cxp)
                        VALUES ($1, $2)
                        ON CONFLICT (user_id) DO UPDATE
                        SET cxp = GREATEST(0, users.cxp + $3)
                        RETURNING cxp
                        """,
                        user_id,
                        target_init,
                        int(delta_cxp),
                    )
                applied_delta = int(new_cxp or 0) - old_cxp
                if applied_delta != 0:
                    await conn.execute(
                        """
                        INSERT INTO user_daily_cxp (user_id, date, cxp_gained)
                        VALUES ($1, $2, $3)
                        ON CONFLICT (user_id, date) DO UPDATE 
                        SET cxp_gained = user_daily_cxp.cxp_gained + $3
                        """,
                        user_id,
                        utc_date,
                        applied_delta,
                    )
                    await self._record_cxp_history_in_tx(
                        conn,
                        user_id=user_id,
                        delta_cxp=applied_delta,
                        balance_after=int(new_cxp or 0),
                        category=category,
                        sub_type=sub_type,
                        counterparty_id=counterparty_id,
                        reference_id=reference_id,
                        metadata=metadata,
                    )
            return True

    async def count_user_category_events_today(
        self,
        user_id: int,
        category: str,
        *,
        as_counterparty: bool = False,
    ) -> int:
        if not self.pool:
            return 0
        today_start = datetime.now(timezone.utc).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        col = "counterparty_id" if as_counterparty else "user_id"
        async with self.pool.acquire() as conn:
            cnt = await conn.fetchval(
                f"""
                SELECT COUNT(*) FROM cxp_history
                WHERE {col} = $1
                  AND category = $2
                  AND created_at >= $3
                """,
                int(user_id),
                category,
                today_start,
            )
            return int(cnt or 0)

    async def put_reaction_grant(
        self,
        *,
        chat_id: int,
        message_id: int,
        reactor_id: int,
        emoji: str,
        author_id: int,
        delta_cxp: int,
    ) -> bool:
        """Store exact reaction delta; returns False if already present (prevents duplicate award)."""
        if not self.pool:
            return False
        async with self.pool.acquire() as conn:
            inserted = await conn.fetchval(
                """
                INSERT INTO reaction_grants (chat_id, message_id, reactor_id, emoji, author_id, delta_cxp)
                VALUES ($1, $2, $3, $4, $5, $6)
                ON CONFLICT (chat_id, message_id, reactor_id, emoji) DO NOTHING
                RETURNING delta_cxp
                """,
                int(chat_id),
                int(message_id),
                int(reactor_id),
                str(emoji)[:32],
                int(author_id),
                int(delta_cxp),
            )
            return inserted is not None

    async def pop_reaction_grant(
        self,
        *,
        chat_id: int,
        message_id: int,
        reactor_id: int,
        emoji: str,
    ) -> int:
        """Remove stored reaction grant and return the exact delta_cxp originally awarded (0 if none)."""
        if not self.pool:
            return 0
        async with self.pool.acquire() as conn:
            val = await conn.fetchval(
                """
                DELETE FROM reaction_grants
                WHERE chat_id = $1 AND message_id = $2 AND reactor_id = $3 AND emoji = $4
                RETURNING delta_cxp
                """,
                int(chat_id),
                int(message_id),
                int(reactor_id),
                str(emoji)[:32],
            )
            return int(val or 0)

    async def get_user_rank(self, cxp):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            count = await conn.fetchval(
                "SELECT COUNT(*) FROM users WHERE cxp > $1 AND (is_blacklisted = FALSE OR is_blacklisted IS NULL)",
                cxp,
            )
            return count + 1

    async def get_leaderboard(self, limit=3, start_date=None, end_date=None):
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            if start_date and end_date:
                return await conn.fetch(
                    """
                    SELECT u.user_id, u.is_admin, u.display_name, u.username, u.cxp AS total_cxp,
                           COALESCE(SUM(d.cxp_gained), 0) AS cxp
                    FROM users u
                    JOIN user_daily_cxp d ON u.user_id = d.user_id
                    LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
                    WHERE d.date >= $1 AND d.date <= $2 AND cl.channel_id IS NULL AND (u.is_blacklisted = FALSE OR u.is_blacklisted IS NULL)
                    GROUP BY u.user_id, u.is_admin, u.display_name, u.username, u.cxp
                    HAVING COALESCE(SUM(d.cxp_gained), 0) > 0
                    ORDER BY cxp DESC
                    LIMIT $3
                    """,
                    start_date, end_date, limit
                )
            else:
                return await conn.fetch(
                    """
                    SELECT u.* FROM users u 
                    LEFT JOIN channel_links cl ON u.user_id = cl.channel_id 
                    WHERE cl.channel_id IS NULL AND (u.is_blacklisted = FALSE OR u.is_blacklisted IS NULL)
                    ORDER BY u.cxp DESC LIMIT $1
                    """, limit
                )

    async def record_message(self, chat_id, message_id, user_id):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                "INSERT INTO messages (chat_id, message_id, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
                chat_id,
                message_id,
                user_id,
            )

    async def get_message_author(self, chat_id, message_id):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            return await conn.fetchval(
                "SELECT user_id FROM messages WHERE chat_id = $1 AND message_id = $2",
                chat_id,
                message_id,
            )

    async def save_original_translation_text(
        self, chat_id: int, message_id: int, text: str
    ):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO translations (chat_id, message_id, original_text) 
                VALUES ($1, $2, $3) 
                ON CONFLICT (chat_id, message_id) DO UPDATE SET original_text = EXCLUDED.original_text
                """,
                chat_id,
                message_id,
                text,
            )

    async def get_translation(self, chat_id: int, message_id: int, lang_code: str):
        """Fetch the specific cached language text if it exists."""
        if not self.pool:
            return None

        # Valid language codes matching our strict columns
        valid_langs = {
            "en", "es", "fr", "pt", "id", "fa", "ru", "uk", "tr",
            "nl", "el", "sk", "de", "it", "hi", "da", "ja", "ar"
        }
        if lang_code not in valid_langs:
            return None

        # Dynamically build the column name (safe because it's strictly validated above)
        column_name = f"lang_{lang_code}"

        async with self.pool.acquire() as conn:
            return await conn.fetchval(
                f"SELECT {column_name} FROM translations WHERE chat_id = $1 AND message_id = $2",
                chat_id,
                message_id,
            )

    async def get_translation_original_text(self, chat_id: int, message_id: int):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            return await conn.fetchval(
                "SELECT original_text FROM translations WHERE chat_id = $1 AND message_id = $2",
                chat_id,
                message_id,
            )

    async def save_translation(
        self, chat_id: int, message_id: int, lang_code: str, translated_text: str
    ):
        if not self.pool:
            return

        valid_langs = {
            "en", "es", "fr", "pt", "id", "fa", "ru", "uk", "tr",
            "nl", "el", "sk", "de", "it", "hi", "da", "ja", "ar"
        }
        if lang_code not in valid_langs:
            return

        column_name = f"lang_{lang_code}"
        async with self.pool.acquire() as conn:
            await conn.execute(
                f"UPDATE translations SET {column_name} = $3 WHERE chat_id = $1 AND message_id = $2",
                chat_id,
                message_id,
                translated_text,
            )

    async def link_translation(
        self,
        chat_id: int,
        message_id: int,
        original_message_id: int,
        author_id: int,
        author_name: str,
    ):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO translated_messages (chat_id, message_id, original_message_id, author_id, author_name)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (chat_id, message_id) DO NOTHING
                """,
                chat_id,
                message_id,
                original_message_id,
                author_id,
                author_name,
            )

    async def get_translation_link(self, chat_id: int, message_id: int):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            return await conn.fetchrow(
                "SELECT original_message_id, author_id, author_name FROM translated_messages WHERE chat_id = $1 AND message_id = $2",
                chat_id,
                message_id,
            )

    async def link_channel(self, channel_id: int, user_id: int):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO channel_links (channel_id, user_id) 
                    VALUES ($1, $2) 
                    ON CONFLICT (channel_id) DO UPDATE SET user_id = EXCLUDED.user_id
                    """,
                    channel_id,
                    user_id,
                )
                
                # Check if channel had existing CXP
                channel_data = await conn.fetchrow("SELECT cxp FROM users WHERE user_id = $1", channel_id)
                if channel_data and channel_data["cxp"] > 0:
                    channel_cxp = channel_data["cxp"]
                    utc_date = datetime.now(timezone.utc).date()
                    # Add to user (ensuring user row exists)
                    new_user_cxp = await conn.fetchval(
                        """
                        INSERT INTO users (user_id, cxp)
                        VALUES ($1, $2)
                        ON CONFLICT (user_id) DO UPDATE
                        SET cxp = users.cxp + $2
                        RETURNING cxp
                        """,
                        user_id,
                        channel_cxp,
                    )
                    await conn.execute(
                        """
                        INSERT INTO user_daily_cxp (user_id, date, cxp_gained)
                        VALUES ($1, $2, $3)
                        ON CONFLICT (user_id, date) DO UPDATE
                        SET cxp_gained = user_daily_cxp.cxp_gained + $3
                        """,
                        user_id,
                        utc_date,
                        channel_cxp,
                    )
                    await self._record_cxp_history_in_tx(
                        conn,
                        user_id=user_id,
                        delta_cxp=channel_cxp,
                        balance_after=new_user_cxp or 0,
                        category="other",
                        sub_type="channel_link",
                        counterparty_id=channel_id,
                    )
                    # Reset channel cxp
                    await conn.execute("UPDATE users SET cxp = 0 WHERE user_id = $1", channel_id)
                    await self._record_cxp_history_in_tx(
                        conn,
                        user_id=channel_id,
                        delta_cxp=-channel_cxp,
                        balance_after=0,
                        category="other",
                        sub_type="channel_link_out",
                        counterparty_id=user_id,
                    )

    async def get_channel_owner(self, channel_id: int):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            return await conn.fetchval(
                "SELECT user_id FROM channel_links WHERE channel_id = $1", channel_id
            )

    async def get_user_channels(self, user_id: int):
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            return await conn.fetch(
                "SELECT channel_id FROM channel_links WHERE user_id = $1", user_id
            )

    async def unlink_channel(self, channel_id: int):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                "DELETE FROM channel_links WHERE channel_id = $1", channel_id
            )


    async def _adjust_cxp_in_tx(
        self,
        conn,
        user_id: int,
        delta_cxp: int,
        utc_date,
        category: str | None = None,
        sub_type: str | None = None,
        counterparty_id: int | None = None,
        reference_id: int | None = None,
        metadata: dict | None = None,
        record_zero: bool = False,
    ) -> tuple[int, int]:
        row = await conn.fetchrow("SELECT cxp FROM users WHERE user_id = $1", user_id)
        old_cxp = (row["cxp"] or 0) if row else 0
        if delta_cxp == 0:
            if category and record_zero:
                await self._record_cxp_history_in_tx(
                    conn,
                    user_id=user_id,
                    delta_cxp=0,
                    balance_after=old_cxp,
                    category=category,
                    sub_type=sub_type,
                    counterparty_id=counterparty_id,
                    reference_id=reference_id,
                    metadata=metadata,
                )
            return old_cxp, old_cxp

        new_cxp = await conn.fetchval(
            "UPDATE users SET cxp = GREATEST(0, cxp + $2) WHERE user_id = $1 RETURNING cxp",
            user_id,
            delta_cxp,
        )
        applied_delta = int(new_cxp or 0) - int(old_cxp or 0)
        await conn.execute(
            """
            INSERT INTO user_daily_cxp (user_id, date, cxp_gained)
            VALUES ($1, $2, $3)
            ON CONFLICT (user_id, date) DO UPDATE
            SET cxp_gained = user_daily_cxp.cxp_gained + $3
            """,
            user_id,
            utc_date,
            applied_delta,
        )
        if category:
            await self._record_cxp_history_in_tx(
                conn,
                user_id=user_id,
                delta_cxp=applied_delta,
                balance_after=new_cxp,
                category=category,
                sub_type=sub_type,
                counterparty_id=counterparty_id,
                reference_id=reference_id,
                metadata=metadata,
            )
        return old_cxp, new_cxp

    async def get_gamble_cooldown_remaining(self, user_id: int) -> int:
        if not self.pool:
            return 0
        async with self.pool.acquire() as conn:
            elapsed = await conn.fetchval(
                """
                SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP - last_gamble_time))
                FROM users
                WHERE user_id = $1
                """,
                user_id,
            )
            if elapsed is not None and elapsed < 3600:
                return max(1, int(3600 - elapsed))
            return 0

    async def place_bet_and_settle(
        self,
        user_id: int,
        bet: int,
        payout: int,
        spin_meta: dict | None = None,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    user_id,
                )
                row = await conn.fetchrow(
                    "SELECT cxp, last_gamble_time FROM users WHERE user_id = $1 FOR UPDATE",
                    user_id,
                )
                if row and row["last_gamble_time"] is not None:
                    elapsed = await conn.fetchval(
                        "SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP - $1::timestamp))",
                        row["last_gamble_time"],
                    )
                    if elapsed is not None and elapsed < 3600:
                        return {
                            "ok": False,
                            "reason": "cooldown",
                            "remaining_seconds": max(1, int(3600 - elapsed)),
                        }

                old_cxp = (row["cxp"] or 0) if row else 0
                if old_cxp < bet:
                    return {
                        "ok": False,
                        "reason": "insufficient_cxp",
                        "current_cxp": old_cxp,
                    }

                net_delta = payout - bet
                if net_delta > 0:
                    gamble_sub_type = "win"
                elif net_delta == 0:
                    gamble_sub_type = "push"
                elif payout > 0:
                    gamble_sub_type = "partial"
                else:
                    gamble_sub_type = "loss"

                meta = {"bet": bet, "payout": payout}
                if spin_meta:
                    meta.update(spin_meta)
                _, new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    user_id,
                    net_delta,
                    utc_date,
                    category="gamble",
                    sub_type=gamble_sub_type,
                    metadata=meta,
                    record_zero=True,
                )
                await conn.execute(
                    "UPDATE users SET last_gamble_time = LOCALTIMESTAMP WHERE user_id = $1",
                    user_id,
                )
                return {
                    "ok": True,
                    "old_cxp": old_cxp,
                    "new_cxp": new_cxp,
                    "net_delta": net_delta,
                }

    async def create_question(
        self,
        asker_id: int,
        asker_name: str,
        question_text: str,
        answer_text: str,
        prize_cxp: int,
        guess_cost: int,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock(777001)")
                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    asker_id,
                )
                row = await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", asker_id
                )
                old_cxp = (row["cxp"] or 0) if row else 0
                if old_cxp < prize_cxp:
                    return {
                        "ok": False,
                        "reason": "insufficient_cxp",
                        "current_cxp": old_cxp,
                    }

                _, new_cxp = await self._adjust_cxp_in_tx(
                    conn, asker_id, -prize_cxp, utc_date
                )

                active_id = await conn.fetchval(
                    "SELECT id FROM questions WHERE status = 'active' LIMIT 1"
                )
                if active_id is None:
                    status = "active"
                    queue_position = 0
                    q_row = await conn.fetchrow(
                        """
                        INSERT INTO questions (
                            asker_id, asker_name, question_text, answer_text,
                            prize_cxp, guess_cost, status, activated_at, expires_at
                        )
                        VALUES (
                            $1, $2, $3, $4, $5, $6, 'active',
                            CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '24 hours'
                        )
                        RETURNING *
                        """,
                        asker_id,
                        (asker_name or "")[:255],
                        question_text,
                        answer_text,
                        prize_cxp,
                        guess_cost,
                    )
                else:
                    status = "queued"
                    queued_count = await conn.fetchval(
                        "SELECT COUNT(*) FROM questions WHERE status = 'queued'"
                    )
                    queue_position = (queued_count or 0) + 1
                    q_row = await conn.fetchrow(
                        """
                        INSERT INTO questions (
                            asker_id, asker_name, question_text, answer_text,
                            prize_cxp, guess_cost, status
                        )
                        VALUES ($1, $2, $3, $4, $5, $6, 'queued')
                        RETURNING *
                        """,
                        asker_id,
                        (asker_name or "")[:255],
                        question_text,
                        answer_text,
                        prize_cxp,
                        guess_cost,
                    )
                await self._record_cxp_history_in_tx(
                    conn,
                    user_id=asker_id,
                    delta_cxp=-prize_cxp,
                    balance_after=new_cxp,
                    category="trivia",
                    sub_type="escrow_prize",
                    reference_id=q_row["id"],
                    metadata={"prize_cxp": prize_cxp, "guess_cost": guess_cost},
                )
                return {
                    "ok": True,
                    "question": dict(q_row),
                    "became_active": status == "active",
                    "queue_position": queue_position,
                    "remaining_cxp": new_cxp,
                }

    async def set_question_message_id(self, question_id: int, group_message_id: int):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                "UPDATE questions SET group_message_id = $2 WHERE id = $1",
                question_id,
                group_message_id,
            )

    async def get_active_question(self):
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT * FROM questions WHERE status = 'active' ORDER BY id ASC LIMIT 1"
            )
            return dict(row) if row else None

    async def get_queued_questions_count(self) -> int:
        if not self.pool:
            return 0
        async with self.pool.acquire() as conn:
            count = await conn.fetchval(
                "SELECT COUNT(*) FROM questions WHERE status = 'queued'"
            )
            return count or 0

    async def _promote_next_queued_question_in_tx(self, conn) -> dict | None:
        next_row = await conn.fetchrow(
            "SELECT * FROM questions WHERE status = 'queued' ORDER BY id ASC LIMIT 1 FOR UPDATE"
        )
        if not next_row:
            return None
        updated_next = await conn.fetchrow(
            """
            UPDATE questions
            SET status = 'active',
                activated_at = CURRENT_TIMESTAMP,
                expires_at = CURRENT_TIMESTAMP + INTERVAL '24 hours'
            WHERE id = $1
            RETURNING *
            """,
            next_row["id"],
        )
        return dict(updated_next) if updated_next else None

    async def submit_question_answer(
        self,
        guesser_id: int,
        normalized_guess: str,
        guesser_name: str | None = None,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        now_utc = datetime.now(timezone.utc)
        utc_date = now_utc.date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock(777001)")
                q = await conn.fetchrow(
                    "SELECT * FROM questions WHERE status = 'active' ORDER BY id ASC LIMIT 1 FOR UPDATE"
                )
                if not q:
                    return {"ok": False, "reason": "no_active_question"}

                q_dict = dict(q)
                exp_at = q_dict.get("expires_at")
                if exp_at is not None:
                    if exp_at.tzinfo is None:
                        exp_at = exp_at.replace(tzinfo=timezone.utc)
                    if exp_at <= now_utc:
                        return {
                            "ok": False,
                            "reason": "question_expired",
                            "question": q_dict,
                        }

                asker_id = q_dict["asker_id"]
                if asker_id == guesser_id:
                    return {
                        "ok": False,
                        "reason": "self_answer",
                        "question": q_dict,
                    }

                for uid in sorted({guesser_id, asker_id}):
                    await conn.execute(
                        "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                        uid,
                    )
                locked_balances = {}
                for uid in sorted({guesser_id, asker_id}):
                    urow = await conn.fetchrow(
                        "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", uid
                    )
                    locked_balances[uid] = (urow["cxp"] or 0) if urow else 0

                guesser_old_cxp = locked_balances[guesser_id]
                guess_cost = q_dict["guess_cost"]
                if guess_cost > 0 and guesser_old_cxp < guess_cost:
                    return {
                        "ok": False,
                        "reason": "insufficient_cxp",
                        "current_cxp": guesser_old_cxp,
                        "guess_cost": guess_cost,
                        "question": q_dict,
                    }

                new_collected = (q_dict["collected_cxp"] or 0) + guess_cost
                new_guess_count = (q_dict["guess_count"] or 0) + 1
                accepted_answers = [
                    a.strip()
                    for a in (q_dict["answer_text"] or "").split(",")
                    if a.strip()
                ]
                is_correct = normalized_guess in accepted_answers

                if not is_correct:
                    _, guesser_new_cxp = await self._adjust_cxp_in_tx(
                        conn,
                        guesser_id,
                        -guess_cost,
                        utc_date,
                        category="trivia",
                        sub_type="wrong_guess",
                        counterparty_id=asker_id,
                        reference_id=q_dict["id"],
                        metadata={"guess_cost": guess_cost},
                        record_zero=True,
                    )
                    await conn.execute(
                        "UPDATE questions SET collected_cxp = $2, guess_count = $3 WHERE id = $1",
                        q_dict["id"],
                        new_collected,
                        new_guess_count,
                    )
                    return {
                        "ok": True,
                        "correct": False,
                        "guess_cost": guess_cost,
                        "guesser_old_cxp": guesser_old_cxp,
                        "guesser_new_cxp": guesser_new_cxp,
                        "collected_cxp": new_collected,
                        "guess_count": new_guess_count,
                        "question": q_dict,
                    }

                prize_cxp = q_dict["prize_cxp"]
                asker_fee_payout = int(round(new_collected * 0.95))
                _, guesser_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    guesser_id,
                    prize_cxp - guess_cost,
                    utc_date,
                    category="trivia",
                    sub_type="win",
                    counterparty_id=asker_id,
                    reference_id=q_dict["id"],
                    metadata={"prize_cxp": prize_cxp, "guess_cost": guess_cost},
                    record_zero=True,
                )
                asker_old_cxp, asker_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    asker_id,
                    asker_fee_payout,
                    utc_date,
                    category="trivia" if asker_fee_payout > 0 else None,
                    sub_type="collect_fees",
                    counterparty_id=guesser_id,
                    reference_id=q_dict["id"],
                    metadata={
                        "collected_cxp": asker_fee_payout,
                        "gross_collected_cxp": new_collected,
                        "guess_count": new_guess_count,
                    },
                )
                await conn.execute(
                    """
                    UPDATE questions
                    SET status = 'answered',
                        collected_cxp = $2,
                        guess_count = $3,
                        winner_id = $4,
                        winner_name = COALESCE($5, winner_name),
                        winning_answer = $6,
                        closed_at = CURRENT_TIMESTAMP
                    WHERE id = $1
                    """,
                    q_dict["id"],
                    new_collected,
                    new_guess_count,
                    guesser_id,
                    (guesser_name or "")[:255] or None,
                    normalized_guess,
                )

                next_q = await self._promote_next_queued_question_in_tx(conn)

                return {
                    "ok": True,
                    "correct": True,
                    "guess_cost": guess_cost,
                    "prize_cxp": prize_cxp,
                    "collected_cxp": asker_fee_payout,
                    "guess_count": new_guess_count,
                    "guesser_old_cxp": guesser_old_cxp,
                    "guesser_new_cxp": guesser_new_cxp,
                    "asker_old_cxp": asker_old_cxp,
                    "asker_new_cxp": asker_new_cxp,
                    "matched_answer": normalized_guess,
                    "accepted_answers": accepted_answers,
                    "question": q_dict,
                    "next_question": next_q,
                }

    async def _refund_quiz_guessers_in_tx(
        self,
        conn,
        question_id: int,
        asker_id: int,
        utc_date,
        sub_type: str,
    ) -> int:
        rows = await conn.fetch(
            """
            SELECT user_id, SUM(-delta_cxp)::int AS refund_cxp
            FROM cxp_history
            WHERE category = 'trivia'
              AND sub_type = 'wrong_guess'
              AND reference_id = $1
              AND delta_cxp < 0
            GROUP BY user_id
            ORDER BY user_id ASC
            """,
            int(question_id),
        )
        total_refunded = 0
        for r in rows:
            g_uid = int(r["user_id"])
            amt = int(r["refund_cxp"] or 0)
            if amt <= 0:
                continue
            await conn.fetchrow("SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", g_uid)
            await self._adjust_cxp_in_tx(
                conn,
                g_uid,
                amt,
                utc_date,
                category="trivia",
                sub_type=sub_type,
                counterparty_id=asker_id,
                reference_id=int(question_id),
                metadata={"refunded_guess_fees": amt},
            )
            total_refunded += amt
        return total_refunded

    async def cancel_active_question(self, actor_id: int, is_admin: bool) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock(777001)")
                q = await conn.fetchrow(
                    "SELECT * FROM questions WHERE status = 'active' ORDER BY id ASC LIMIT 1 FOR UPDATE"
                )
                if not q:
                    return {"ok": False, "reason": "no_active_question"}

                q_dict = dict(q)
                asker_id = q_dict["asker_id"]
                if not is_admin and asker_id != actor_id:
                    return {
                        "ok": False,
                        "reason": "forbidden",
                        "question": q_dict,
                    }

                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    asker_id,
                )
                await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", asker_id
                )

                prize_cxp = q_dict["prize_cxp"]
                guessers_refunded = await self._refund_quiz_guessers_in_tx(
                    conn, q_dict["id"], asker_id, utc_date, "cancel_guess_refund"
                )
                asker_old_cxp, asker_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    asker_id,
                    prize_cxp,
                    utc_date,
                    category="trivia",
                    sub_type="cancel_refund",
                    reference_id=q_dict["id"],
                    metadata={
                        "prize_returned": prize_cxp,
                        "collected_paid": 0,
                        "guessers_refunded_cxp": guessers_refunded,
                        "guess_count": q_dict["guess_count"] or 0,
                    },
                )

                await conn.execute(
                    "UPDATE questions SET status = 'cancelled', closed_at = CURRENT_TIMESTAMP WHERE id = $1",
                    q_dict["id"],
                )

                next_q = await self._promote_next_queued_question_in_tx(conn)
                accepted_answers = [
                    a.strip()
                    for a in (q_dict["answer_text"] or "").split(",")
                    if a.strip()
                ]

                return {
                    "ok": True,
                    "was_active": True,
                    "cancelled_question": q_dict,
                    "accepted_answers": accepted_answers,
                    "prize_returned": prize_cxp,
                    "collected_paid": 0,
                    "guessers_refunded_cxp": guessers_refunded,
                    "guess_count": q_dict["guess_count"] or 0,
                    "asker_old_cxp": asker_old_cxp,
                    "asker_new_cxp": asker_new_cxp,
                    "next_question": next_q,
                }

    async def cancel_question_by_id(
        self,
        question_id: int,
        actor_id: int,
        is_admin: bool = False,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock(777001)")
                q = await conn.fetchrow(
                    "SELECT * FROM questions WHERE id = $1 FOR UPDATE",
                    int(question_id),
                )
                if not q:
                    return {"ok": False, "reason": "not_found"}

                q_dict = dict(q)
                q_status = q_dict["status"]
                if q_status not in ("active", "queued"):
                    return {
                        "ok": False,
                        "reason": "already_closed",
                        "status": q_status,
                    }

                asker_id = int(q_dict["asker_id"])
                if not is_admin and asker_id != int(actor_id):
                    return {
                        "ok": False,
                        "reason": "forbidden",
                        "question": q_dict,
                    }

                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    asker_id,
                )
                await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", asker_id
                )

                prize_cxp = int(q_dict["prize_cxp"] or 0)
                guessers_refunded = (
                    await self._refund_quiz_guessers_in_tx(
                        conn, q_dict["id"], asker_id, utc_date, "cancel_guess_refund"
                    )
                    if q_status == "active"
                    else 0
                )
                asker_old_cxp, asker_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    asker_id,
                    prize_cxp,
                    utc_date,
                    category="trivia",
                    sub_type="cancel_refund",
                    reference_id=q_dict["id"],
                    metadata={
                        "prize_returned": prize_cxp,
                        "collected_paid": 0,
                        "guessers_refunded_cxp": guessers_refunded,
                        "guess_count": q_dict["guess_count"] or 0,
                        "was_active": q_status == "active",
                    },
                )

                await conn.execute(
                    "UPDATE questions SET status = 'cancelled', closed_at = CURRENT_TIMESTAMP WHERE id = $1",
                    q_dict["id"],
                )

                was_active = q_status == "active"
                next_q = (
                    await self._promote_next_queued_question_in_tx(conn)
                    if was_active
                    else None
                )
                accepted_answers = [
                    a.strip()
                    for a in (q_dict["answer_text"] or "").split(",")
                    if a.strip()
                ]

                return {
                    "ok": True,
                    "was_active": was_active,
                    "cancelled_question": q_dict,
                    "accepted_answers": accepted_answers,
                    "prize_returned": prize_cxp,
                    "collected_paid": 0,
                    "guessers_refunded_cxp": guessers_refunded,
                    "guess_count": q_dict["guess_count"] or 0,
                    "asker_old_cxp": asker_old_cxp,
                    "asker_new_cxp": asker_new_cxp,
                    "next_question": next_q,
                }

    async def expire_overdue_active_question(self) -> dict | None:
        if not self.pool:
            return None

        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock(777001)")
                q = await conn.fetchrow(
                    """
                    SELECT *
                    FROM questions
                    WHERE status = 'active'
                      AND expires_at IS NOT NULL
                      AND expires_at <= CURRENT_TIMESTAMP
                    ORDER BY id ASC
                    LIMIT 1
                    FOR UPDATE
                    """
                )
                if not q:
                    return None

                q_dict = dict(q)
                asker_id = int(q_dict["asker_id"])
                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    asker_id,
                )
                await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", asker_id
                )

                prize_cxp = int(q_dict["prize_cxp"] or 0)
                guessers_refunded = await self._refund_quiz_guessers_in_tx(
                    conn, q_dict["id"], asker_id, utc_date, "expire_guess_refund"
                )
                asker_old_cxp, asker_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    asker_id,
                    prize_cxp,
                    utc_date,
                    category="trivia",
                    sub_type="expire_refund",
                    reference_id=q_dict["id"],
                    metadata={
                        "prize_returned": prize_cxp,
                        "collected_paid": 0,
                        "guessers_refunded_cxp": guessers_refunded,
                        "guess_count": q_dict["guess_count"] or 0,
                        "expired_after_hours": 24,
                    },
                )

                await conn.execute(
                    "UPDATE questions SET status = 'expired', closed_at = CURRENT_TIMESTAMP WHERE id = $1",
                    q_dict["id"],
                )

                next_q = await self._promote_next_queued_question_in_tx(conn)
                accepted_answers = [
                    a.strip()
                    for a in (q_dict["answer_text"] or "").split(",")
                    if a.strip()
                ]

                return {
                    "ok": True,
                    "expired_question": q_dict,
                    "accepted_answers": accepted_answers,
                    "prize_returned": prize_cxp,
                    "collected_paid": 0,
                    "guessers_refunded_cxp": guessers_refunded,
                    "guess_count": q_dict["guess_count"] or 0,
                    "asker_old_cxp": asker_old_cxp,
                    "asker_new_cxp": asker_new_cxp,
                    "next_question": next_q,
                }

    async def get_quiz_show_state(self, caller_id: int) -> dict:
        if not self.pool:
            return {
                "active_question": None,
                "total_queued": 0,
                "my_queued_questions": [],
                "queue_lineup": [],
                "recent_history": [],
                "leaderboard": [],
            }

        now_utc = datetime.now(timezone.utc)
        async with self.pool.acquire() as conn:
            active_row = await conn.fetchrow(
                """
                SELECT q.*,
                       COALESCE(NULLIF(u.display_name, ''), NULLIF(q.asker_name, ''), u.username, 'User ' || q.asker_id::text) AS resolved_asker_name,
                       u.username AS asker_username
                FROM questions q
                LEFT JOIN users u ON u.user_id = q.asker_id
                WHERE q.status = 'active'
                ORDER BY q.id ASC
                LIMIT 1
                """
            )
            active_obj = None
            if active_row:
                exp_at = active_row["expires_at"]
                if exp_at is not None and exp_at.tzinfo is None:
                    exp_at = exp_at.replace(tzinfo=timezone.utc)
                act_at = active_row["activated_at"] or active_row["created_at"]
                if act_at is not None and act_at.tzinfo is None:
                    act_at = act_at.replace(tzinfo=timezone.utc)
                rem_sec = (
                    max(0, int((exp_at - now_utc).total_seconds()))
                    if exp_at is not None
                    else 86400
                )
                is_mine = int(active_row["asker_id"]) == int(caller_id)
                active_obj = {
                    "id": int(active_row["id"]),
                    "asker_id": int(active_row["asker_id"]),
                    "asker_name": active_row["resolved_asker_name"],
                    "asker_username": active_row["asker_username"],
                    "question_text": active_row["question_text"],
                    "prize_cxp": int(active_row["prize_cxp"] or 0),
                    "guess_cost": int(active_row["guess_cost"] or 0),
                    "collected_cxp": int(active_row["collected_cxp"] or 0),
                    "guess_count": int(active_row["guess_count"] or 0),
                    "activated_at": act_at.isoformat() if act_at else None,
                    "expires_at": exp_at.isoformat() if exp_at else None,
                    "remaining_seconds": rem_sec,
                    "is_mine": is_mine,
                    "my_accepted_answers": (
                        [
                            a.strip()
                            for a in (active_row["answer_text"] or "").split(",")
                            if a.strip()
                        ]
                        if is_mine
                        else None
                    ),
                }

            queued_rows = await conn.fetch(
                """
                SELECT q.*,
                       ROW_NUMBER() OVER (ORDER BY q.id ASC) AS queue_position,
                       COALESCE(NULLIF(u.display_name, ''), NULLIF(q.asker_name, ''), u.username, 'User ' || q.asker_id::text) AS resolved_asker_name,
                       u.username AS asker_username
                FROM questions q
                LEFT JOIN users u ON u.user_id = q.asker_id
                WHERE q.status = 'queued'
                ORDER BY q.id ASC
                """
            )
            my_queued: list[dict] = []
            queue_lineup: list[dict] = []
            for qr in queued_rows:
                pos = int(qr["queue_position"])
                is_mine = int(qr["asker_id"]) == int(caller_id)
                c_at = qr["created_at"]
                if c_at is not None and c_at.tzinfo is None:
                    c_at = c_at.replace(tzinfo=timezone.utc)
                c_iso = c_at.isoformat() if c_at else None
                if is_mine:
                    ans_list = [
                        a.strip()
                        for a in (qr["answer_text"] or "").split(",")
                        if a.strip()
                    ]
                    my_queued.append(
                        {
                            "id": int(qr["id"]),
                            "queue_position": pos,
                            "question_text": qr["question_text"],
                            "prize_cxp": int(qr["prize_cxp"] or 0),
                            "guess_cost": int(qr["guess_cost"] or 0),
                            "accepted_answers": ans_list,
                            "created_at": c_iso,
                        }
                    )
                queue_lineup.append(
                    {
                        "id": int(qr["id"]),
                        "queue_position": pos,
                        "asker_id": int(qr["asker_id"]),
                        "asker_name": qr["resolved_asker_name"],
                        "asker_username": qr["asker_username"],
                        "prize_cxp": int(qr["prize_cxp"] or 0),
                        "guess_cost": int(qr["guess_cost"] or 0),
                        "is_mine": is_mine,
                        "question_text": qr["question_text"] if is_mine else None,
                        "created_at": c_iso,
                    }
                )

            history_rows = await conn.fetch(
                """
                SELECT q.*,
                       COALESCE(NULLIF(ua.display_name, ''), NULLIF(q.asker_name, ''), ua.username, 'User ' || q.asker_id::text) AS resolved_asker_name,
                       COALESCE(NULLIF(uw.display_name, ''), NULLIF(q.winner_name, ''), uw.username, CASE WHEN q.winner_id IS NOT NULL THEN 'User ' || q.winner_id::text ELSE NULL END) AS resolved_winner_name
                FROM questions q
                LEFT JOIN users ua ON ua.user_id = q.asker_id
                LEFT JOIN users uw ON uw.user_id = q.winner_id
                WHERE q.status IN ('answered', 'cancelled', 'expired')
                ORDER BY q.closed_at DESC NULLS LAST, q.id DESC
                LIMIT 20
                """
            )
            recent_history: list[dict] = []
            for hr in history_rows:
                cl_at = hr["closed_at"] or hr["created_at"]
                if cl_at is not None and cl_at.tzinfo is None:
                    cl_at = cl_at.replace(tzinfo=timezone.utc)
                revealed = [
                    a.strip()
                    for a in (hr["answer_text"] or "").split(",")
                    if a.strip()
                ]
                recent_history.append(
                    {
                        "id": int(hr["id"]),
                        "status": hr["status"],
                        "asker_id": int(hr["asker_id"]),
                        "asker_name": hr["resolved_asker_name"],
                        "question_text": hr["question_text"],
                        "prize_cxp": int(hr["prize_cxp"] or 0),
                        "guess_cost": int(hr["guess_cost"] or 0),
                        "collected_cxp": int(hr["collected_cxp"] or 0),
                        "guess_count": int(hr["guess_count"] or 0),
                        "winner_id": int(hr["winner_id"]) if hr["winner_id"] is not None else None,
                        "winner_name": hr["resolved_winner_name"],
                        "winning_answer": hr["winning_answer"],
                        "revealed_answers": revealed,
                        "closed_at": cl_at.isoformat() if cl_at else None,
                    }
                )

            lb_rows = await conn.fetch(
                """
                WITH wins AS (
                    SELECT winner_id AS user_id,
                           COUNT(*)::int AS questions_won,
                           COALESCE(SUM(prize_cxp), 0)::bigint AS prize_cxp_won
                    FROM questions
                    WHERE status = 'answered' AND winner_id IS NOT NULL AND winner_id > 0
                    GROUP BY winner_id
                ),
                hosted AS (
                    SELECT asker_id AS user_id,
                           COUNT(*)::int AS questions_hosted,
                           COALESCE(SUM(collected_cxp), 0)::bigint AS fees_collected_cxp
                    FROM questions
                    WHERE status IN ('answered', 'cancelled', 'expired', 'active') AND asker_id > 0
                    GROUP BY asker_id
                ),
                combined AS (
                    SELECT COALESCE(w.user_id, h.user_id) AS user_id,
                           COALESCE(w.questions_won, 0) AS questions_won,
                           COALESCE(w.prize_cxp_won, 0) AS prize_cxp_won,
                           COALESCE(h.questions_hosted, 0) AS questions_hosted,
                           COALESCE(h.fees_collected_cxp, 0) AS fees_collected_cxp
                    FROM wins w
                    FULL OUTER JOIN hosted h ON h.user_id = w.user_id
                )
                SELECT c.user_id,
                       COALESCE(NULLIF(u.display_name, ''), u.username, 'User ' || c.user_id::text) AS display_name,
                       u.username,
                       COALESCE(u.cxp, 0) AS cxp,
                       c.questions_won,
                       c.prize_cxp_won,
                       c.questions_hosted,
                       c.fees_collected_cxp
                FROM combined c
                LEFT JOIN users u ON u.user_id = c.user_id
                WHERE (c.questions_won > 0 OR c.questions_hosted > 0)
                ORDER BY c.questions_won DESC, c.prize_cxp_won DESC, c.questions_hosted DESC, c.fees_collected_cxp DESC
                LIMIT 20
                """
            )

            return {
                "active_question": active_obj,
                "total_queued": len(queued_rows),
                "my_queued_questions": my_queued,
                "queue_lineup": queue_lineup,
                "recent_history": recent_history,
                "leaderboard": [
                    {
                        "rank": idx + 1,
                        "user_id": int(r["user_id"]),
                        "display_name": r["display_name"],
                        "username": r["username"],
                        "cxp": int(r["cxp"] or 0),
                        "questions_won": int(r["questions_won"] or 0),
                        "prize_cxp_won": int(r["prize_cxp_won"] or 0),
                        "questions_hosted": int(r["questions_hosted"] or 0),
                        "fees_collected_cxp": int(r["fees_collected_cxp"] or 0),
                    }
                    for idx, r in enumerate(lb_rows)
                ],
            }

    async def get_user_app_themes(self, user_id: int) -> dict:
        if not self.pool:
            return {
                "equipped_app_theme": "cyber_nexus",
                "unlocked_app_themes": ["cyber_nexus"],
                "cxp": 0,
            }
        async with self.pool.acquire() as conn:
            await conn.execute(
                "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                int(user_id),
            )
            row = await conn.fetchrow(
                """
                SELECT COALESCE(cxp, 0) AS cxp,
                       COALESCE(equipped_app_theme, 'cyber_nexus') AS equipped_app_theme,
                       COALESCE(unlocked_app_themes, ARRAY['cyber_nexus']::TEXT[]) AS unlocked_app_themes
                FROM users
                WHERE user_id = $1
                """,
                int(user_id),
            )
            unlocked = list(row["unlocked_app_themes"] or ["cyber_nexus"])
            if "cyber_nexus" not in unlocked:
                unlocked.insert(0, "cyber_nexus")
            return {
                "cxp": int(row["cxp"] or 0),
                "equipped_app_theme": row["equipped_app_theme"] or "cyber_nexus",
                "unlocked_app_themes": unlocked,
            }

    async def select_user_app_theme(
        self,
        user_id: int,
        theme_key: str,
        cost_cxp: int,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}
        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    int(user_id),
                )
                row = await conn.fetchrow(
                    """
                    SELECT COALESCE(cxp, 0) AS cxp,
                           COALESCE(equipped_app_theme, 'cyber_nexus') AS equipped_app_theme,
                           COALESCE(unlocked_app_themes, ARRAY['cyber_nexus']::TEXT[]) AS unlocked_app_themes
                    FROM users
                    WHERE user_id = $1
                    FOR UPDATE
                    """,
                    int(user_id),
                )
                cur_cxp = int(row["cxp"] or 0)
                unlocked = list(row["unlocked_app_themes"] or ["cyber_nexus"])
                if "cyber_nexus" not in unlocked:
                    unlocked.insert(0, "cyber_nexus")

                purchased = False
                new_cxp = cur_cxp
                if theme_key not in unlocked:
                    if cost_cxp > 0 and cur_cxp < cost_cxp:
                        return {
                            "ok": False,
                            "reason": "insufficient_cxp",
                            "current_cxp": cur_cxp,
                            "cost_cxp": cost_cxp,
                        }
                    if cost_cxp > 0:
                        _, new_cxp = await self._adjust_cxp_in_tx(
                            conn,
                            int(user_id),
                            -int(cost_cxp),
                            utc_date,
                            category="curio",
                            sub_type="app_theme_buy",
                            metadata={"theme_key": theme_key, "cost_cxp": int(cost_cxp)},
                        )
                    unlocked.append(theme_key)
                    purchased = True

                await conn.execute(
                    """
                    UPDATE users
                    SET equipped_app_theme = $2,
                        unlocked_app_themes = $3
                    WHERE user_id = $1
                    """,
                    int(user_id),
                    theme_key,
                    unlocked,
                )
                return {
                    "ok": True,
                    "purchased": purchased,
                    "cost_cxp": int(cost_cxp) if purchased else 0,
                    "old_cxp": cur_cxp,
                    "new_cxp": new_cxp,
                    "equipped_app_theme": theme_key,
                    "unlocked_app_themes": unlocked,
                }

    async def get_user_app_backgrounds(self, user_id: int) -> dict:
        if not self.pool:
            return {
                "equipped_app_bg": "cyber_skyline",
                "unlocked_app_bgs": ["cyber_skyline"],
                "cxp": 0,
            }
        async with self.pool.acquire() as conn:
            await conn.execute(
                "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                int(user_id),
            )
            row = await conn.fetchrow(
                """
                SELECT COALESCE(cxp, 0) AS cxp,
                       COALESCE(equipped_app_bg, 'cyber_skyline') AS equipped_app_bg,
                       COALESCE(unlocked_app_bgs, ARRAY['cyber_skyline']::TEXT[]) AS unlocked_app_bgs
                FROM users
                WHERE user_id = $1
                """,
                int(user_id),
            )
            unlocked = list(row["unlocked_app_bgs"] or ["cyber_skyline"])
            if "cyber_skyline" not in unlocked:
                unlocked.insert(0, "cyber_skyline")
            return {
                "cxp": int(row["cxp"] or 0),
                "equipped_app_bg": row["equipped_app_bg"] or "cyber_skyline",
                "unlocked_app_bgs": unlocked,
            }

    async def select_user_app_background(
        self,
        user_id: int,
        bg_key: str,
        cost_cxp: int,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}
        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    int(user_id),
                )
                row = await conn.fetchrow(
                    """
                    SELECT COALESCE(cxp, 0) AS cxp,
                           COALESCE(equipped_app_bg, 'cyber_skyline') AS equipped_app_bg,
                           COALESCE(unlocked_app_bgs, ARRAY['cyber_skyline']::TEXT[]) AS unlocked_app_bgs
                    FROM users
                    WHERE user_id = $1
                    FOR UPDATE
                    """,
                    int(user_id),
                )
                cur_cxp = int(row["cxp"] or 0)
                unlocked = list(row["unlocked_app_bgs"] or ["cyber_skyline"])
                if "cyber_skyline" not in unlocked:
                    unlocked.insert(0, "cyber_skyline")

                purchased = False
                new_cxp = cur_cxp
                if bg_key not in unlocked:
                    if cost_cxp > 0 and cur_cxp < cost_cxp:
                        return {
                            "ok": False,
                            "reason": "insufficient_cxp",
                            "needed": cost_cxp,
                            "cxp": cur_cxp,
                        }
                    if cost_cxp > 0:
                        _, new_cxp = await self._adjust_cxp_in_tx(
                            conn,
                            int(user_id),
                            -int(cost_cxp),
                            utc_date,
                            category="curio",
                            sub_type="app_bg_buy",
                            metadata={"bg_key": bg_key, "cost_cxp": int(cost_cxp)},
                        )
                    unlocked.append(bg_key)
                    purchased = True

                await conn.execute(
                    """
                    UPDATE users
                    SET equipped_app_bg = $2,
                        unlocked_app_bgs = $3
                    WHERE user_id = $1
                    """,
                    int(user_id),
                    bg_key,
                    unlocked,
                )
                return {
                    "ok": True,
                    "purchased": purchased,
                    "cost_cxp": int(cost_cxp) if purchased else 0,
                    "old_cxp": cur_cxp,
                    "new_cxp": new_cxp,
                    "equipped_app_bg": bg_key,
                    "unlocked_app_bgs": unlocked,
                }

    async def get_user_titles(self, user_id: int) -> dict:
        if not self.pool:
            return {
                "equipped_title": None,
                "unlocked_titles": [],
                "cxp": 0,
            }
        async with self.pool.acquire() as conn:
            await conn.execute(
                "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                int(user_id),
            )
            row = await conn.fetchrow(
                """
                SELECT COALESCE(cxp, 0) AS cxp,
                       equipped_title,
                       COALESCE(unlocked_titles, ARRAY[]::TEXT[]) AS unlocked_titles
                FROM users
                WHERE user_id = $1
                """,
                int(user_id),
            )
            return {
                "cxp": int(row["cxp"] or 0),
                "equipped_title": row["equipped_title"] or None,
                "unlocked_titles": list(row["unlocked_titles"] or []),
            }

    async def select_user_title(
        self,
        user_id: int,
        title_key: str | None,
        cost_cxp: int,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}
        utc_date = datetime.now(timezone.utc).date()
        clean_key = (title_key or "").strip() or None
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    int(user_id),
                )
                row = await conn.fetchrow(
                    """
                    SELECT COALESCE(cxp, 0) AS cxp,
                           equipped_title,
                           COALESCE(unlocked_titles, ARRAY[]::TEXT[]) AS unlocked_titles
                    FROM users
                    WHERE user_id = $1
                    FOR UPDATE
                    """,
                    int(user_id),
                )
                cur_cxp = int(row["cxp"] or 0)
                unlocked = list(row["unlocked_titles"] or [])

                purchased = False
                new_cxp = cur_cxp
                if clean_key is not None and clean_key not in unlocked:
                    if cost_cxp > 0 and cur_cxp < cost_cxp:
                        return {
                            "ok": False,
                            "reason": "insufficient_cxp",
                            "current_cxp": cur_cxp,
                            "cost_cxp": cost_cxp,
                        }
                    if cost_cxp > 0:
                        _, new_cxp = await self._adjust_cxp_in_tx(
                            conn,
                            int(user_id),
                            -int(cost_cxp),
                            utc_date,
                            category="curio",
                            sub_type="title_buy",
                            metadata={"title_key": clean_key, "cost_cxp": int(cost_cxp)},
                        )
                    unlocked.append(clean_key)
                    purchased = True

                await conn.execute(
                    """
                    UPDATE users
                    SET equipped_title = $2,
                        unlocked_titles = $3
                    WHERE user_id = $1
                    """,
                    int(user_id),
                    clean_key,
                    unlocked,
                )
                return {
                    "ok": True,
                    "purchased": purchased,
                    "cost_cxp": int(cost_cxp) if purchased else 0,
                    "old_cxp": cur_cxp,
                    "new_cxp": new_cxp,
                    "equipped_title": clean_key,
                    "unlocked_titles": unlocked,
                }


    async def attempt_steal(
        self,
        thief_id: int,
        *,
        target_user_id: int | None = None,
        target_fee_cxp: int = 125,
    ) -> dict:
        """
        Execute a random steal (0 CXP fee) or targeted steal (`target_fee_cxp` = 50 CXP fee),
        applying the thief's permanent upgrades (`min_steal` 25..50, `max_steal` 100..200,
        `cooldown` 60m..30m) and evaluating the target's defenses in priority order:
          1. Single-Use Reversal Trap (`traps > 0`): reverses steal so target earns CXP from thief!
          2. Single-Use Aegis Shield (`single_shields > 0`): blocks 100% of 1 steal attempt!
          3. Multi-Use Timed 50% Dampener Shield (`half_shield_until > NOW()`): protects 50%!
          4. Undefended: steals `min(desired_amount, target_cxp)`.
        """
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        import random as _rnd

        now_utc = datetime.now(timezone.utc)
        utc_date = now_utc.date()
        is_targeted = target_user_id is not None

        if is_targeted:
            if int(target_user_id) == int(thief_id):
                return {"ok": False, "reason": "self_target"}
            if int(target_user_id) <= 0 or int(target_user_id) in (777000, 136817688, 1087968824):
                return {"ok": False, "reason": "invalid_target"}

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    thief_id,
                )
                await conn.execute(
                    "INSERT INTO steal_user_state (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                    thief_id,
                )

                thief_st_pre = await conn.fetchrow(
                    "SELECT * FROM steal_user_state WHERE user_id = $1",
                    thief_id,
                )
                max_lvl_pre = min(10, max(0, int((thief_st_pre["max_steal_level"] if thief_st_pre else 0) or 0)))
                min_lvl_pre = min(5, max(0, int((thief_st_pre["min_steal_level"] if thief_st_pre else 0) or 0)))
                cd_lvl_pre = min(6, max(0, int((thief_st_pre["cooldown_level"] if thief_st_pre else 0) or 0)))
                cooldown_sec = (60 - 5 * cd_lvl_pre) * 60

                elapsed = await conn.fetchval(
                    """
                    SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP - last_steal_time))
                    FROM users
                    WHERE user_id = $1
                    """,
                    thief_id,
                )
                if elapsed is not None and elapsed < cooldown_sec:
                    return {
                        "ok": False,
                        "reason": "cooldown",
                        "remaining_seconds": max(1, int(cooldown_sec - elapsed)),
                        "cooldown_seconds": cooldown_sec,
                    }

                locked_target: dict | None = None
                thief_old_cxp = 0
                users_by_id: dict[int, Any] = {}
                steal_by_id: dict[int, Any] = {}

                if is_targeted:
                    cand_id = int(target_user_id)
                    unlinked_chan = await conn.fetchval(
                        "SELECT channel_id FROM channel_links WHERE channel_id = $1",
                        cand_id,
                    )
                    if unlinked_chan is not None:
                        return {"ok": False, "reason": "invalid_target"}

                    cand_exists = await conn.fetchval(
                        "SELECT user_id FROM users WHERE user_id = $1", cand_id
                    )
                    if not cand_exists:
                        return {"ok": False, "reason": "target_not_found"}

                    await conn.execute(
                        "INSERT INTO steal_user_state (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                        cand_id,
                    )
                    for uid in sorted({int(thief_id), cand_id}):
                        users_by_id[uid] = await conn.fetchrow(
                            "SELECT * FROM users WHERE user_id = $1 FOR UPDATE", uid
                        )
                        steal_by_id[uid] = await conn.fetchrow(
                            "SELECT * FROM steal_user_state WHERE user_id = $1 FOR UPDATE", uid
                        )

                    thief_row = users_by_id[int(thief_id)]
                    thief_st = steal_by_id[int(thief_id)]
                    cd_lvl = min(6, max(0, int((thief_st["cooldown_level"] if thief_st else 0) or 0)))
                    cooldown_sec = (60 - 5 * cd_lvl) * 60

                    if thief_row and thief_row["last_steal_time"] is not None:
                        elapsed_locked = await conn.fetchval(
                            "SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP - $1::timestamp))",
                            thief_row["last_steal_time"],
                        )
                        if elapsed_locked is not None and elapsed_locked < cooldown_sec:
                            return {
                                "ok": False,
                                "reason": "cooldown",
                                "remaining_seconds": max(1, int(cooldown_sec - elapsed_locked)),
                                "cooldown_seconds": cooldown_sec,
                            }

                    thief_old_cxp = int((thief_row["cxp"] or 0) if thief_row else 0)
                    if thief_old_cxp < target_fee_cxp:
                        return {
                            "ok": False,
                            "reason": "insufficient_fee_cxp",
                            "required_cxp": target_fee_cxp,
                            "current_cxp": thief_old_cxp,
                        }

                    cand_row = users_by_id[cand_id]
                    if not cand_row or int(cand_row["cxp"] or 0) < 1:
                        return {"ok": False, "reason": "target_broke"}
                    locked_target = dict(cand_row)
                else:
                    min_steal_pre = 100 + 30 * min_lvl_pre
                    for _ in range(3):
                        candidate_id = await conn.fetchval(
                            """
                            SELECT u.user_id
                            FROM users u
                            LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
                            WHERE u.user_id != $1
                              AND u.user_id > 0
                              AND u.user_id NOT IN (777000, 136817688, 1087968824)
                              AND cl.channel_id IS NULL
                              AND u.cxp >= $2
                            ORDER BY RANDOM()
                            LIMIT 1
                            """,
                            thief_id,
                            min_steal_pre,
                        )
                        if candidate_id is None:
                            candidate_id = await conn.fetchval(
                                """
                                SELECT u.user_id
                                FROM users u
                                LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
                                WHERE u.user_id != $1
                                  AND u.user_id > 0
                                  AND u.user_id NOT IN (777000, 136817688, 1087968824)
                                  AND cl.channel_id IS NULL
                                  AND u.cxp >= 1
                                ORDER BY RANDOM()
                                LIMIT 1
                                """,
                                thief_id,
                            )
                        if candidate_id is None:
                            return {"ok": False, "reason": "no_valid_target"}

                        await conn.execute(
                            "INSERT INTO steal_user_state (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                            int(candidate_id),
                        )
                        users_by_id = {}
                        steal_by_id = {}
                        for uid in sorted({int(thief_id), int(candidate_id)}):
                            users_by_id[uid] = await conn.fetchrow(
                                "SELECT * FROM users WHERE user_id = $1 FOR UPDATE", uid
                            )
                            steal_by_id[uid] = await conn.fetchrow(
                                "SELECT * FROM steal_user_state WHERE user_id = $1 FOR UPDATE", uid
                            )

                        thief_row = users_by_id[int(thief_id)]
                        thief_st = steal_by_id[int(thief_id)]
                        cd_lvl = min(6, max(0, int((thief_st["cooldown_level"] if thief_st else 0) or 0)))
                        cooldown_sec = (60 - 5 * cd_lvl) * 60

                        if thief_row and thief_row["last_steal_time"] is not None:
                            elapsed_locked = await conn.fetchval(
                                "SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP - $1::timestamp))",
                                thief_row["last_steal_time"],
                            )
                            if elapsed_locked is not None and elapsed_locked < cooldown_sec:
                                return {
                                    "ok": False,
                                    "reason": "cooldown",
                                    "remaining_seconds": max(1, int(cooldown_sec - elapsed_locked)),
                                    "cooldown_seconds": cooldown_sec,
                                }

                        cand_row = users_by_id[int(candidate_id)]
                        if cand_row and int(cand_row["cxp"] or 0) >= 1:
                            locked_target = dict(cand_row)
                            thief_old_cxp = int((thief_row["cxp"] or 0) if thief_row else 0)
                            break

                if not locked_target:
                    return {"ok": False, "reason": "no_valid_target"}

                target_id = int(locked_target["user_id"])
                thief_st = steal_by_id[int(thief_id)]
                target_st = steal_by_id[target_id]

                max_lvl = min(10, max(0, int((thief_st["max_steal_level"] if thief_st else max_lvl_pre) or 0)))
                min_lvl = min(5, max(0, int((thief_st["min_steal_level"] if thief_st else min_lvl_pre) or 0)))
                max_steal = 350 + 50 * max_lvl
                min_steal = 100 + 30 * min_lvl
                target_cur_cxp = int(locked_target.get("cxp") or 0)
                whale_bonus = (
                    min(450, int((target_cur_cxp - 50000) * 0.03))
                    if target_cur_cxp > 50000
                    else 0
                )
                desired_amount = _rnd.randint(min_steal, max(min_steal, max_steal)) + whale_bonus

                fee_paid = 0
                thief_cxp_after_fee = thief_old_cxp
                if is_targeted and target_fee_cxp > 0:
                    fee_paid = int(target_fee_cxp)
                    _, thief_cxp_after_fee = await self._adjust_cxp_in_tx(
                        conn,
                        thief_id,
                        -fee_paid,
                        utc_date,
                        category="steal",
                        sub_type="target_fee",
                        counterparty_id=target_id,
                        metadata={"fee_cxp": fee_paid},
                    )

                await conn.execute(
                    "UPDATE users SET last_steal_time = LOCALTIMESTAMP WHERE user_id = $1",
                    thief_id,
                )
                targeted_inc = 1 if is_targeted else 0

                target_traps = int((target_st["traps"] or 0) if target_st else 0)
                target_shields = int((target_st["single_shields"] or 0) if target_st else 0)
                half_until = target_st["half_shield_until"] if target_st else None
                if half_until is not None and half_until.tzinfo is None:
                    half_until = half_until.replace(tzinfo=timezone.utc)
                half_active = bool(half_until and half_until > now_utc)

                # 1. Single-Use Reversal Trap
                if target_traps > 0:
                    reversed_amount = min(desired_amount, max(0, int(thief_cxp_after_fee)))
                    await conn.execute(
                        """
                        UPDATE steal_user_state
                        SET traps = GREATEST(0, traps - 1),
                            traps_triggered = traps_triggered + 1,
                            trap_reversed_cxp = trap_reversed_cxp + $2,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE user_id = $1
                        """,
                        target_id,
                        reversed_amount,
                    )
                    await conn.execute(
                        """
                        UPDATE steal_user_state
                        SET steals_failed = steals_failed + 1,
                            targeted_steals = targeted_steals + $2,
                            total_lost_to_thieves_cxp = total_lost_to_thieves_cxp + $3,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE user_id = $1
                        """,
                        thief_id,
                        targeted_inc,
                        reversed_amount,
                    )
                    if reversed_amount > 0:
                        _, thief_new_cxp = await self._adjust_cxp_in_tx(
                            conn,
                            thief_id,
                            -reversed_amount,
                            utc_date,
                            category="steal",
                            sub_type="trapped_loss",
                            counterparty_id=target_id,
                            metadata={"desired_amount": desired_amount, "targeted": is_targeted},
                        )
                        target_old_cxp, target_new_cxp = await self._adjust_cxp_in_tx(
                            conn,
                            target_id,
                            reversed_amount,
                            utc_date,
                            category="steal",
                            sub_type="trap_reversal",
                            counterparty_id=thief_id,
                            metadata={"desired_amount": desired_amount, "targeted": is_targeted},
                        )
                    else:
                        thief_new_cxp = thief_cxp_after_fee
                        target_old_cxp = int(locked_target["cxp"] or 0)
                        target_new_cxp = target_old_cxp
                        await self._record_cxp_history_in_tx(
                            conn,
                            user_id=thief_id,
                            delta_cxp=0,
                            balance_after=thief_new_cxp,
                            category="steal",
                            sub_type="trapped_loss",
                            counterparty_id=target_id,
                        )
                        await self._record_cxp_history_in_tx(
                            conn,
                            user_id=target_id,
                            delta_cxp=0,
                            balance_after=target_new_cxp,
                            category="steal",
                            sub_type="trap_reversal",
                            counterparty_id=thief_id,
                        )
                    return {
                        "ok": True,
                        "outcome": "trapped",
                        "trapped": True,
                        "shielded": False,
                        "half_shielded": False,
                        "targeted": is_targeted,
                        "fee_paid_cxp": fee_paid,
                        "reversed_amount": reversed_amount,
                        "stolen_amount": 0,
                        "desired_amount": desired_amount,
                        "min_steal": min_steal,
                        "max_steal": max_steal,
                        "cooldown_seconds": cooldown_sec,
                        "target": locked_target,
                        "target_old_cxp": target_old_cxp,
                        "target_new_cxp": target_new_cxp,
                        "thief_old_cxp": thief_old_cxp,
                        "thief_new_cxp": thief_new_cxp,
                    }

                # 2. Single-Use Aegis Shield (100% block)
                if target_shields > 0:
                    await conn.execute(
                        """
                        UPDATE steal_user_state
                        SET single_shields = GREATEST(0, single_shields - 1),
                            shields_triggered = shields_triggered + 1,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE user_id = $1
                        """,
                        target_id,
                    )
                    await conn.execute(
                        """
                        UPDATE steal_user_state
                        SET steals_failed = steals_failed + 1,
                            targeted_steals = targeted_steals + $2,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE user_id = $1
                        """,
                        thief_id,
                        targeted_inc,
                    )
                    await self._record_cxp_history_in_tx(
                        conn,
                        user_id=thief_id,
                        delta_cxp=0,
                        balance_after=thief_cxp_after_fee,
                        category="steal",
                        sub_type="blocked",
                        counterparty_id=target_id,
                    )
                    await self._record_cxp_history_in_tx(
                        conn,
                        user_id=target_id,
                        delta_cxp=0,
                        balance_after=int(locked_target["cxp"] or 0),
                        category="steal",
                        sub_type="defended",
                        counterparty_id=thief_id,
                    )
                    return {
                        "ok": True,
                        "outcome": "shielded",
                        "trapped": False,
                        "shielded": True,
                        "half_shielded": False,
                        "targeted": is_targeted,
                        "fee_paid_cxp": fee_paid,
                        "reversed_amount": 0,
                        "stolen_amount": 0,
                        "desired_amount": desired_amount,
                        "min_steal": min_steal,
                        "max_steal": max_steal,
                        "cooldown_seconds": cooldown_sec,
                        "target": locked_target,
                        "target_old_cxp": int(locked_target["cxp"] or 0),
                        "target_new_cxp": int(locked_target["cxp"] or 0),
                        "thief_old_cxp": thief_old_cxp,
                        "thief_new_cxp": thief_cxp_after_fee,
                    }

                # 3. Multi-Use Timed 50% Dampener Shield OR 4. Undefended
                if half_active:
                    effective_desired = max(1, desired_amount // 2)
                    protected_amount = desired_amount - effective_desired
                else:
                    effective_desired = desired_amount
                    protected_amount = 0

                target_available = int(locked_target["cxp"] or 0)
                actual_stolen = min(effective_desired, target_available)

                await conn.execute(
                    """
                    UPDATE steal_user_state
                    SET half_shields_triggered = half_shields_triggered + $2,
                        total_lost_to_thieves_cxp = total_lost_to_thieves_cxp + $3,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    """,
                    target_id,
                    1 if half_active else 0,
                    actual_stolen,
                )
                await conn.execute(
                    """
                    UPDATE steal_user_state
                    SET steals_succeeded = steals_succeeded + 1,
                        targeted_steals = targeted_steals + $2,
                        total_stolen_cxp = total_stolen_cxp + $3,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    """,
                    thief_id,
                    targeted_inc,
                    actual_stolen,
                )

                target_old_cxp, target_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    target_id,
                    -actual_stolen,
                    utc_date,
                    category="steal",
                    sub_type="robbed",
                    counterparty_id=thief_id,
                    metadata={
                        "capped": actual_stolen < effective_desired,
                        "half_shielded": half_active,
                        "protected_amount": protected_amount,
                        "targeted": is_targeted,
                    },
                )
                _, thief_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    thief_id,
                    actual_stolen,
                    utc_date,
                    category="steal",
                    sub_type="stole",
                    counterparty_id=target_id,
                    metadata={
                        "desired_amount": desired_amount,
                        "effective_desired": effective_desired,
                        "half_shielded": half_active,
                        "protected_amount": protected_amount,
                        "capped": actual_stolen < effective_desired,
                        "targeted": is_targeted,
                    },
                )

                return {
                    "ok": True,
                    "outcome": "half_shielded" if half_active else "stolen",
                    "trapped": False,
                    "shielded": False,
                    "half_shielded": half_active,
                    "protected_amount": protected_amount,
                    "targeted": is_targeted,
                    "fee_paid_cxp": fee_paid,
                    "reversed_amount": 0,
                    "stolen_amount": actual_stolen,
                    "desired_amount": desired_amount,
                    "effective_desired": effective_desired,
                    "capped": actual_stolen < effective_desired,
                    "min_steal": min_steal,
                    "max_steal": max_steal,
                    "cooldown_seconds": cooldown_sec,
                    "target": locked_target,
                    "target_old_cxp": target_old_cxp,
                    "target_new_cxp": target_new_cxp,
                    "thief_old_cxp": thief_old_cxp,
                    "thief_new_cxp": thief_new_cxp,
                }

    async def transfer_cxp(
        self,
        sender_id: int,
        recipient_id: int,
        amount: int | None = None,
        *,
        transfer_all: bool = False,
        reference_id: int | None = None,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}
        if sender_id == recipient_id:
            return {"ok": False, "reason": "self_transfer"}
        if not transfer_all and (amount is None or amount < 1):
            return {"ok": False, "reason": "invalid_amount"}

        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                for uid in sorted({sender_id, recipient_id}):
                    await conn.execute(
                        "INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                        uid,
                    )

                rows_by_id = {}
                for uid in sorted({sender_id, recipient_id}):
                    rows_by_id[uid] = await conn.fetchrow(
                        "SELECT * FROM users WHERE user_id = $1 FOR UPDATE", uid
                    )

                sender_row = rows_by_id.get(sender_id)
                sender_old_cxp = (sender_row["cxp"] or 0) if sender_row else 0
                actual_amount = sender_old_cxp if transfer_all else int(amount)

                if actual_amount < 1 or sender_old_cxp < actual_amount:
                    return {
                        "ok": False,
                        "reason": "insufficient_cxp",
                        "current_cxp": sender_old_cxp,
                    }

                _, sender_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    sender_id,
                    -actual_amount,
                    utc_date,
                    category="give",
                    sub_type="sent",
                    counterparty_id=recipient_id,
                    reference_id=reference_id,
                )
                recipient_old_cxp, recipient_new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    recipient_id,
                    actual_amount,
                    utc_date,
                    category="give",
                    sub_type="received",
                    counterparty_id=sender_id,
                    reference_id=reference_id,
                )

                return {
                    "ok": True,
                    "amount": actual_amount,
                    "sender_old_cxp": sender_old_cxp,
                    "sender_new_cxp": sender_new_cxp,
                    "recipient_old_cxp": recipient_old_cxp,
                    "recipient_new_cxp": recipient_new_cxp,
                }

    async def get_user_cxp_history_data(self, user_id: int) -> dict | None:
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            user_row = await conn.fetchrow(
                "SELECT * FROM users WHERE user_id = $1", user_id
            )
            daily_rows = await conn.fetch(
                """
                SELECT date, cxp_gained
                FROM user_daily_cxp
                WHERE user_id = $1
                ORDER BY date ASC
                """,
                user_id,
            )
            ledger_rows = await conn.fetch(
                """
                SELECT id, delta_cxp, balance_after, category, sub_type,
                       counterparty_id, reference_id, metadata, created_at
                FROM cxp_history
                WHERE user_id = $1
                ORDER BY created_at ASC, id ASC
                """,
                user_id,
            )
            question_rows = await conn.fetch(
                """
                SELECT id, asker_id, prize_cxp, guess_cost, collected_cxp,
                       guess_count, status, winner_id, created_at, closed_at
                FROM questions
                WHERE asker_id = $1 OR winner_id = $1
                ORDER BY id ASC
                """,
                user_id,
            )
            return {
                "user": dict(user_row) if user_row else None,
                "daily": [dict(r) for r in daily_rows],
                "ledger": [dict(r) for r in ledger_rows],
                "questions": [dict(r) for r in question_rows],
            }

    # =====================================================================
    # GROUP CHAT ARCHIVE & LONG-TERM CONTINUOUS MEMORY ENGINE METHODS
    # =====================================================================

    @staticmethod
    def _format_vector_literal(embedding: list[float] | None) -> str | None:
        if not embedding:
            return None
        return "[" + ",".join(f"{float(v):.7f}" for v in embedding) + "]"

    async def record_group_chat_message(
        self,
        chat_id: int,
        message_id: int,
        user_id: int | None,
        sender_name: str | None,
        sender_username: str | None,
        content: str,
        *,
        is_bot: bool = False,
        reply_to_message_id: int | None = None,
        thread_id: int | None = None,
        media_type: str | None = None,
        media_file_id: str | None = None,
        media_file_name: str | None = None,
        media_mime_type: str | None = None,
        created_at: datetime | None = None,
        memory_digested: bool = False,
    ):
        if not self.pool or not content:
            return
        if created_at is None:
            created_at = datetime.now(timezone.utc)
        elif created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)

        clean_name = (sender_name or "")[:255] or None
        clean_uname = (sender_username or "").lstrip("@")[:255] or None
        clean_media = (media_type or "")[:64] or None
        clean_fid = (media_file_id or "").strip() or None
        clean_fname = (media_file_name or "").strip()[:255] or None
        clean_fmime = (media_mime_type or "").strip()[:128] or None

        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO group_chat_messages (
                    chat_id, message_id, thread_id, user_id, sender_name, sender_username,
                    is_bot, reply_to_message_id, content, media_type, media_file_id,
                    media_file_name, media_mime_type, created_at, memory_digested
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
                ON CONFLICT (chat_id, message_id) DO UPDATE
                SET content = EXCLUDED.content,
                    sender_name = COALESCE(EXCLUDED.sender_name, group_chat_messages.sender_name),
                    sender_username = COALESCE(EXCLUDED.sender_username, group_chat_messages.sender_username),
                    media_type = COALESCE(EXCLUDED.media_type, group_chat_messages.media_type),
                    media_file_id = COALESCE(EXCLUDED.media_file_id, group_chat_messages.media_file_id),
                    media_file_name = COALESCE(EXCLUDED.media_file_name, group_chat_messages.media_file_name),
                    media_mime_type = COALESCE(EXCLUDED.media_mime_type, group_chat_messages.media_mime_type)
                """,
                chat_id,
                message_id,
                thread_id,
                user_id,
                clean_name,
                clean_uname,
                is_bot,
                reply_to_message_id,
                content,
                clean_media,
                clean_fid,
                clean_fname,
                clean_fmime,
                created_at,
                memory_digested,
            )

    async def get_message_media_file_ids(
        self, chat_id: int, message_ids: list[int]
    ) -> dict[int, str]:
        """Look up stored Telegram `media_file_id`s for specific `message_id`s in `chat_id`."""
        if not self.pool or not message_ids:
            return {}
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT message_id, media_file_id
                FROM group_chat_messages
                WHERE chat_id = $1
                  AND message_id = ANY($2::bigint[])
                  AND media_file_id IS NOT NULL
                """,
                chat_id,
                [int(m) for m in message_ids],
            )
            return {int(r["message_id"]): str(r["media_file_id"]) for r in rows}

    async def get_latest_group_image_file_id(
        self, chat_id: int
    ) -> tuple[int, str] | None:
        """Return `(message_id, media_file_id)` for the most recent image message in `chat_id`."""
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT message_id, media_file_id
                FROM group_chat_messages
                WHERE chat_id = $1
                  AND media_file_id IS NOT NULL
                  AND (
                      COALESCE(media_type, 'photo') IN ('photo', 'sticker', 'animation', 'video')
                      OR (
                          media_type = 'document'
                          AND COALESCE(media_mime_type, '') LIKE 'image/%'
                          AND COALESCE(media_mime_type, '') <> 'image/svg+xml'
                      )
                  )
                ORDER BY created_at DESC, message_id DESC
                LIMIT 1
                """,
                chat_id,
            )
            if row and row["media_file_id"]:
                return int(row["message_id"]), str(row["media_file_id"])
            return None

    async def get_message_file_records(
        self, chat_id: int, message_ids: list[int]
    ) -> dict[int, dict]:
        """Look up stored file attachment metadata (`media_file_id`, `media_file_name`, `media_mime_type`, `media_type`) for specific `message_id`s."""
        if not self.pool or not message_ids:
            return {}
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT message_id, media_type, media_file_id, media_file_name, media_mime_type
                FROM group_chat_messages
                WHERE chat_id = $1
                  AND message_id = ANY($2::bigint[])
                  AND media_file_id IS NOT NULL
                """,
                chat_id,
                [int(m) for m in message_ids],
            )
            return {int(r["message_id"]): dict(r) for r in rows}

    async def get_latest_group_file_record(
        self, chat_id: int
    ) -> dict | None:
        """Return the most recent non-image file/audio attachment record in `chat_id`."""
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT message_id, media_type, media_file_id, media_file_name, media_mime_type
                FROM group_chat_messages
                WHERE chat_id = $1
                  AND media_file_id IS NOT NULL
                  AND media_type IN ('document', 'audio', 'voice')
                  AND (
                      COALESCE(media_mime_type, '') NOT LIKE 'image/%'
                      OR COALESCE(media_mime_type, '') = 'image/svg+xml'
                  )
                ORDER BY created_at DESC, message_id DESC
                LIMIT 1
                """,
                chat_id,
            )
            return dict(row) if row else None

    async def get_recent_group_messages(
        self,
        chat_id: int,
        limit: int = 100,
        exclude_bot_noise: bool = True,
    ) -> list[dict]:
        """
        Fetch the floating context window of the N most recent messages in `chat_id`,
        returned in chronological order (oldest -> newest).
        Filters out repetitive automated game/cooldown/stats/translation bot output so the
        100-message window stays dense with real conversation and AI dialogue.
        """
        if not self.pool:
            return []

        async with self.pool.acquire() as conn:
            if exclude_bot_noise:
                rows = await conn.fetch(
                    """
                    SELECT message_id, thread_id, user_id, sender_name, sender_username,
                           is_bot, reply_to_message_id, content, media_type, media_file_id,
                           media_file_name, media_mime_type, created_at
                    FROM group_chat_messages
                    WHERE chat_id = $1
                      AND NOT (
                          is_bot = TRUE AND (
                              content LIKE '🎰%'
                              OR content LIKE '🚨 JACKPOT%'
                              OR content LIKE '⏳%'
                              OR content LIKE '📊 Statistics for%'
                              OR content LIKE '📊 CXP History%'
                              OR content LIKE '🏆 %Leaderboard%'
                              OR content LIKE '🎯 %stole%'
                              OR content LIKE '🛡️ Shield detected%'
                              OR content LIKE '🎉 %has reached Level%'
                              OR content LIKE '⚠️ Unlinked Channel%'
                              OR content LIKE '💝 %'
                              OR content LIKE '💸 %'
                              OR content LIKE '🃏%'
                              OR content LIKE '⚔️%'
                              OR content LIKE '🇺🇸 [EN]%'
                              OR content LIKE '🇲🇽 [ES]%'
                              OR content LIKE '🇫🇷 [FR]%'
                              OR content LIKE '🇩🇪 [DE]%'
                              OR content LIKE '🇮🇹 [IT]%'
                              OR content LIKE '🇳🇱 [NL]%'
                              OR content LIKE '🇵🇹 [PT]%'
                              OR content LIKE '🇷🇺 [RU]%'
                              OR content LIKE '🇺🇦 [UK]%'
                              OR content LIKE '🇬🇷 [EL]%'
                              OR content LIKE '🇸🇰 [SK]%'
                              OR content LIKE '🇹🇷 [TR]%'
                              OR content LIKE '🇮🇷 [FA]%'
                              OR content LIKE '🇮🇩 [ID]%'
                              OR content LIKE '🇮🇳 [HI]%'
                              OR content LIKE '🇦🇫 [DA]%'
                              OR content LIKE '🇯🇵 [JA]%'
                              OR content LIKE '🇸🇦 [AR]%'
                          )
                      )
                      AND content !~ '^/(gamble|g|bet|slots|slot|spin|triad|cards|duel|tt|steal|s|rob|yoink|heist|mug|level|lvl|xp|cxp|stats|rank|bal|balance|me|leaderboard|lb|top|ranks|leaders|history|h|hist|chart|charts|graph|ledger|pnl|give|gift|donate|send|admingive|admingift|admindonate|adminsend|refreshmemory|compilememory|curatememory|ping|status|latency|pong|checkid|uid|whois)([[:space:]]|$|@)'
                    ORDER BY created_at DESC, message_id DESC
                    LIMIT $2
                    """,
                    chat_id,
                    limit,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT message_id, thread_id, user_id, sender_name, sender_username,
                           is_bot, reply_to_message_id, content, media_type, media_file_id,
                           media_file_name, media_mime_type, created_at
                    FROM group_chat_messages
                    WHERE chat_id = $1
                    ORDER BY created_at DESC, message_id DESC
                    LIMIT $2
                    """,
                    chat_id,
                    limit,
                )
        result = [dict(r) for r in rows]
        result.reverse()
        return result

    async def search_group_chat_messages(
        self,
        chat_id: int,
        *,
        query_str: str | None = None,
        user_filter: str | None = None,
        order: str = "newest",
        time_range: str | None = None,
        limit: int = 20,
    ) -> list[dict]:
        """
        Search across all historical & live messages in `group_chat_messages`,
        expanding top matches with ±1 neighboring message for conversational context.
        """
        if not self.pool:
            return []

        limit = max(1, min(35, int(limit or 20)))
        sort_dir = "ASC" if (order or "").lower() == "oldest" else "DESC"

        where_clauses = ["chat_id = $1"]
        params: list = [chat_id]

        # Optional user filter (by @username, display name, or numeric ID)
        if user_filter and user_filter.strip():
            uf = user_filter.strip().lstrip("@")
            if uf.lstrip("-").isdigit():
                params.append(int(uf))
                where_clauses.append(f"user_id = ${len(params)}")
            else:
                params.append(f"%{uf}%")
                p_idx = len(params)
                where_clauses.append(
                    f"(sender_name ILIKE ${p_idx} OR sender_username ILIKE ${p_idx})"
                )

        # Optional time_range filter
        now_utc = datetime.now(timezone.utc)
        if time_range and time_range.strip():
            tr = time_range.strip().lower()
            if tr == "today":
                start_t = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)
                params.append(start_t)
                where_clauses.append(f"created_at >= ${len(params)}")
            elif tr == "yesterday":
                start_today = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)
                start_yest = start_today - timedelta(days=1)
                params.extend([start_yest, start_today])
                where_clauses.append(
                    f"(created_at >= ${len(params) - 1} AND created_at < ${len(params)})"
                )
            elif tr in ("week", "this_week", "past_week", "7d"):
                params.append(now_utc - timedelta(days=7))
                where_clauses.append(f"created_at >= ${len(params)}")
            elif tr in ("month", "this_month", "past_month", "30d"):
                params.append(now_utc - timedelta(days=30))
                where_clauses.append(f"created_at >= ${len(params)}")
            elif tr not in ("all", "all_time"):
                for fmt in ("%Y-%m-%d", "%Y-%m"):
                    try:
                        parsed_dt = datetime.strptime(tr, fmt).replace(tzinfo=timezone.utc)
                        if fmt == "%Y-%m-%d":
                            end_dt = parsed_dt + timedelta(days=1)
                        else:
                            end_dt = parsed_dt + timedelta(days=32)
                            end_dt = end_dt.replace(day=1)
                        params.extend([parsed_dt, end_dt])
                        where_clauses.append(
                            f"(created_at >= ${len(params) - 1} AND created_at < ${len(params)})"
                        )
                        break
                    except ValueError:
                        continue

        # Keyword / phrase search
        terms: list[str] = []
        if query_str and query_str.strip():
            raw_q = query_str.strip()
            stop = {
                "the", "and", "for", "with", "about", "what", "when", "where",
                "who", "why", "how", "did", "does", "was", "were", "are", "have",
                "has", "had", "that", "this", "from", "they", "you", "your", "said",
                "say", "talk", "talked", "talking", "mention", "mentioned", "chat",
            }
            words = [w for w in raw_q.split() if len(w) >= 2 and w.lower() not in stop]
            terms = words[:6] if words else [raw_q]

            term_conds = []
            if len(terms) > 1:
                params.append(f"%{' '.join(terms)}%")
                term_conds.append(f"content ILIKE ${len(params)}")
            for t in terms:
                params.append(f"%{t}%")
                term_conds.append(f"content ILIKE ${len(params)}")
            where_clauses.append("(" + " OR ".join(term_conds) + ")")

        params.append(limit)
        sql = f"""
            SELECT message_id, user_id, sender_name, sender_username, is_bot,
                   reply_to_message_id, content, created_at
            FROM group_chat_messages
            WHERE {' AND '.join(where_clauses)}
            ORDER BY created_at {sort_dir}, message_id {sort_dir}
            LIMIT ${len(params)}
        """

        async with self.pool.acquire() as conn:
            matched_rows = await conn.fetch(sql, *params)
            if not matched_rows:
                return []

            # Expand with ±1 message_id neighborhood when searching specific keywords for context
            if terms and len(matched_rows) <= 15:
                neighbor_ids: set[int] = set()
                for r in matched_rows:
                    mid = int(r["message_id"])
                    neighbor_ids.update({mid - 1, mid, mid + 1})
                expanded = await conn.fetch(
                    """
                    SELECT message_id, user_id, sender_name, sender_username, is_bot,
                           reply_to_message_id, content, created_at
                    FROM group_chat_messages
                    WHERE chat_id = $1 AND message_id = ANY($2::bigint[])
                    ORDER BY created_at ASC, message_id ASC
                    """,
                    chat_id,
                    sorted(neighbor_ids),
                )
                return [dict(r) for r in expanded]

            out = [dict(r) for r in matched_rows]
            out.sort(key=lambda r: (r["created_at"], r["message_id"]))
            return out

    async def upsert_user_memory_profile(
        self,
        user_id: int,
        canonical_name: str,
        *,
        username: str | None = None,
        known_aliases: list[str] | None = None,
        bio_summary: str | None = None,
        personality_and_style: str | None = None,
        interests: list[str] | None = None,
        notable_facts: list[str] | None = None,
        message_count: int | None = None,
        first_seen_at: datetime | None = None,
        last_seen_at: datetime | None = None,
    ):
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            existing = await conn.fetchrow(
                "SELECT * FROM user_memory_profiles WHERE user_id = $1", user_id
            )
            if existing:
                def _merge_list(old_raw, new_items, cap=25):
                    old_list = json.loads(old_raw) if isinstance(old_raw, str) else (list(old_raw) if old_raw else [])
                    merged = list(old_list)
                    seen_low = {str(x).lower() for x in merged}
                    for item in (new_items or []):
                        s = str(item).strip()
                        if s and s.lower() not in seen_low:
                            seen_low.add(s.lower())
                            merged.append(s)
                    return merged[:cap]

                merged_aliases = _merge_list(existing["known_aliases"], known_aliases, cap=15)
                merged_interests = _merge_list(existing["interests"], interests, cap=25)
                merged_facts = _merge_list(existing["notable_facts"], notable_facts, cap=30)

                new_bio = bio_summary if bio_summary else existing["bio_summary"]
                new_style = (
                    personality_and_style
                    if personality_and_style
                    else existing["personality_and_style"]
                )
                new_uname = (username or "").lstrip("@") or existing["username"]
                new_cname = canonical_name or existing["canonical_name"]
                new_mcnt = (
                    message_count
                    if message_count is not None
                    else (existing["message_count"] or 0)
                )
                f_seen = first_seen_at or existing["first_seen_at"]
                if existing["first_seen_at"] and first_seen_at:
                    f_seen = min(existing["first_seen_at"], first_seen_at)
                l_seen = last_seen_at or existing["last_seen_at"]
                if existing["last_seen_at"] and last_seen_at:
                    l_seen = max(existing["last_seen_at"], last_seen_at)

                await conn.execute(
                    """
                    UPDATE user_memory_profiles
                    SET canonical_name = $2,
                        username = $3,
                        known_aliases = $4::jsonb,
                        bio_summary = $5,
                        personality_and_style = $6,
                        interests = $7::jsonb,
                        notable_facts = $8::jsonb,
                        message_count = $9,
                        first_seen_at = $10,
                        last_seen_at = $11,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    """,
                    user_id,
                    new_cname[:255],
                    new_uname[:255] if new_uname else None,
                    json.dumps(merged_aliases, ensure_ascii=False),
                    new_bio or "",
                    new_style or "",
                    json.dumps(merged_interests, ensure_ascii=False),
                    json.dumps(merged_facts, ensure_ascii=False),
                    new_mcnt,
                    f_seen,
                    l_seen,
                )
            else:
                await conn.execute(
                    """
                    INSERT INTO user_memory_profiles (
                        user_id, canonical_name, username, known_aliases,
                        bio_summary, personality_and_style, interests, notable_facts,
                        message_count, first_seen_at, last_seen_at
                    )
                    VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11)
                    """,
                    user_id,
                    (canonical_name or f"User {user_id}")[:255],
                    (username or "").lstrip("@")[:255] or None,
                    json.dumps(known_aliases or [], ensure_ascii=False),
                    bio_summary or "",
                    personality_and_style or "",
                    json.dumps(interests or [], ensure_ascii=False),
                    json.dumps(notable_facts or [], ensure_ascii=False),
                    message_count or 0,
                    first_seen_at,
                    last_seen_at,
                )

    async def get_user_memory_profiles_by_ids(self, user_ids: list[int]) -> dict[int, dict]:
        if not self.pool or not user_ids:
            return {}
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                "SELECT * FROM user_memory_profiles WHERE user_id = ANY($1::bigint[])",
                user_ids,
            )
            return {int(r["user_id"]): dict(r) for r in rows}

    async def get_all_user_memory_profiles(self, limit: int = 50) -> list[dict]:
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT * FROM user_memory_profiles
                ORDER BY message_count DESC, updated_at DESC
                LIMIT $1
                """,
                limit,
            )
            return [dict(r) for r in rows]

    async def find_member_profiles(self, search_str: str) -> list[dict]:
        if not self.pool or not search_str:
            return []
        clean = search_str.strip().lstrip("@")
        if not clean:
            return []
        async with self.pool.acquire() as conn:
            if clean.lstrip("-").isdigit():
                rows = await conn.fetch(
                    "SELECT * FROM user_memory_profiles WHERE user_id = $1",
                    int(clean),
                )
                if rows:
                    return [dict(r) for r in rows]

            rows = await conn.fetch(
                """
                SELECT * FROM user_memory_profiles
                WHERE username ILIKE $1
                   OR canonical_name ILIKE $1
                   OR canonical_name ILIKE ('%' || $1 || '%')
                   OR known_aliases::text ILIKE ('%' || $1 || '%')
                ORDER BY (username ILIKE $1) DESC, (canonical_name ILIKE $1) DESC, message_count DESC
                LIMIT 5
                """,
                clean,
            )
            return [dict(r) for r in rows]

    async def upsert_memory_document(
        self,
        *,
        scope: str,
        category: str,
        title: str,
        summary: str,
        content: str,
        subject_user_id: int | None = None,
        subject_name: str | None = None,
        attributes: dict | None = None,
        importance_score: float = 5.0,
        confidence_score: float = 0.9,
        source_start_msg_id: int | None = None,
        source_end_msg_id: int | None = None,
        embedding: list[float] | None = None,
        keywords: list[tuple[str, float]] | None = None,
        source_origin: str = "chat",
        cap_initial_importance: bool = False,
    ) -> int | None:
        """
        Insert or update a `memory_documents` row with BOTH exact-title AND `pgvector`
        semantic cosine-similarity deduplication (`>= 0.875` within the same subject),
        multi-session reinforcement counting, and keyword re-indexing.
        """
        if not self.pool or not title or not summary:
            return None

        clean_scope = "COMMUNITY" if subject_user_id is None else (scope or "USER").upper()
        clean_title = title.strip()[:255]
        clean_subj_name = (subject_name or "")[:255] or None
        attr_json = json.dumps(attributes or {}, ensure_ascii=False)
        raw_imp = max(1.0, min(10.0, float(importance_score or 5.0)))
        if cap_initial_importance:
            if category == "DIRECTIVE":
                imp = min(9.0, raw_imp)
            elif category in ("USER_FACT", "PROJECT_KNOWLEDGE"):
                imp = min(7.4, raw_imp)
            else:
                imp = min(6.5, raw_imp)
        else:
            imp = raw_imp

        conf = max(0.0, min(1.0, float(confidence_score or 0.9)))
        vec_lit = self._format_vector_literal(embedding)
        clean_origin = (source_origin or "chat").strip()[:32]

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                existing_row = await conn.fetchrow(
                    """
                    SELECT id, title, summary, content, importance_score,
                           COALESCE(reinforcement_count, 1) AS reinforcement_count,
                           COALESCE(last_reinforced_at, created_at, CURRENT_TIMESTAMP) AS last_reinforced_at
                    FROM memory_documents
                    WHERE COALESCE(subject_user_id, 0) = COALESCE($1::bigint, 0)
                      AND LOWER(title) = LOWER($2)
                    LIMIT 1
                    """,
                    subject_user_id,
                    clean_title,
                )

                # Semantic pgvector deduplication when title differs slightly
                if not existing_row and vec_lit and self.has_pgvector:
                    existing_row = await conn.fetchrow(
                        """
                        SELECT id, title, summary, content, importance_score,
                               COALESCE(reinforcement_count, 1) AS reinforcement_count,
                               COALESCE(last_reinforced_at, created_at, CURRENT_TIMESTAMP) AS last_reinforced_at,
                               (1.0 - (embedding <=> $2::vector)) AS sim
                        FROM memory_documents
                        WHERE COALESCE(subject_user_id, 0) = COALESCE($1::bigint, 0)
                          AND embedding IS NOT NULL
                          AND (1.0 - (embedding <=> $2::vector)) >= 0.875
                        ORDER BY embedding <=> $2::vector ASC
                        LIMIT 1
                        """,
                        subject_user_id,
                        vec_lit,
                    )

                if existing_row:
                    existing_id = int(existing_row["id"])
                    old_reinf = int(existing_row["reinforcement_count"] or 1)
                    last_reinf_ts = existing_row["last_reinforced_at"]
                    now_utc = datetime.now(timezone.utc)
                    elapsed_hrs = (
                        (now_utc - last_reinf_ts).total_seconds() / 3600.0
                        if isinstance(last_reinf_ts, datetime)
                        else 24.0
                    )
                    # Multi-session reinforcement: distinct sessions (>= 6h apart) boost weight!
                    is_distinct_session = elapsed_hrs >= 6.0
                    next_reinf = old_reinf + (1 if is_distinct_session else 0)
                    old_imp = float(existing_row["importance_score"] or 5.0)
                    next_imp = min(
                        10.0,
                        max(old_imp, imp) + (0.45 if is_distinct_session else 0.0),
                    )

                    old_content = (existing_row["content"] or "").strip()
                    new_content = content.strip()
                    if not old_content or new_content.lower() in old_content.lower():
                        merged_content = old_content or new_content
                    elif old_content.lower() in new_content.lower() or len(new_content) >= len(old_content) * 1.15:
                        merged_content = new_content
                    else:
                        combined = f"{old_content} {new_content}".strip()
                        merged_content = combined[:950] if len(combined) > 950 else combined

                    old_summary = (existing_row["summary"] or "").strip()
                    merged_summary = summary if len(summary) >= len(old_summary) * 0.7 else old_summary

                    if vec_lit and self.has_pgvector:
                        doc_id = await conn.fetchval(
                            """
                            UPDATE memory_documents
                            SET scope = $2,
                                subject_name = COALESCE($3, subject_name),
                                category = $4,
                                summary = $5,
                                content = $6,
                                attributes = memory_documents.attributes || $7::jsonb,
                                importance_score = $8,
                                confidence_score = $9,
                                source_end_msg_id = COALESCE($10, source_end_msg_id),
                                embedding = $11::vector,
                                reinforcement_count = $12,
                                last_reinforced_at = CASE WHEN $13 THEN CURRENT_TIMESTAMP ELSE memory_documents.last_reinforced_at END,
                                updated_at = CURRENT_TIMESTAMP
                            WHERE id = $1
                            RETURNING id
                            """,
                            existing_id,
                            clean_scope,
                            clean_subj_name,
                            category,
                            merged_summary,
                            merged_content,
                            attr_json,
                            next_imp,
                            conf,
                            source_end_msg_id,
                            vec_lit,
                            next_reinf,
                            is_distinct_session,
                        )
                    else:
                        doc_id = await conn.fetchval(
                            """
                            UPDATE memory_documents
                            SET scope = $2,
                                subject_name = COALESCE($3, subject_name),
                                category = $4,
                                summary = $5,
                                content = $6,
                                attributes = memory_documents.attributes || $7::jsonb,
                                importance_score = $8,
                                confidence_score = $9,
                                source_end_msg_id = COALESCE($10, source_end_msg_id),
                                reinforcement_count = $11,
                                last_reinforced_at = CASE WHEN $12 THEN CURRENT_TIMESTAMP ELSE memory_documents.last_reinforced_at END,
                                updated_at = CURRENT_TIMESTAMP
                            WHERE id = $1
                            RETURNING id
                            """,
                            existing_id,
                            clean_scope,
                            clean_subj_name,
                            category,
                            merged_summary,
                            merged_content,
                            attr_json,
                            next_imp,
                            conf,
                            source_end_msg_id,
                            next_reinf,
                            is_distinct_session,
                        )
                else:
                    if vec_lit and self.has_pgvector:
                        doc_id = await conn.fetchval(
                            """
                            INSERT INTO memory_documents (
                                scope, subject_user_id, subject_name, category, title,
                                summary, content, attributes, importance_score, confidence_score,
                                source_start_msg_id, source_end_msg_id, embedding,
                                reinforcement_count, last_reinforced_at, source_origin
                            )
                            VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13::vector, 1, CURRENT_TIMESTAMP, $14)
                            RETURNING id
                            """,
                            clean_scope,
                            subject_user_id,
                            clean_subj_name,
                            category,
                            clean_title,
                            summary,
                            content,
                            attr_json,
                            imp,
                            conf,
                            source_start_msg_id,
                            source_end_msg_id,
                            vec_lit,
                            clean_origin,
                        )
                    else:
                        doc_id = await conn.fetchval(
                            """
                            INSERT INTO memory_documents (
                                scope, subject_user_id, subject_name, category, title,
                                summary, content, attributes, importance_score, confidence_score,
                                source_start_msg_id, source_end_msg_id,
                                reinforcement_count, last_reinforced_at, source_origin
                            )
                            VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, 1, CURRENT_TIMESTAMP, $13)
                            RETURNING id
                            """,
                            clean_scope,
                            subject_user_id,
                            clean_subj_name,
                            category,
                            clean_title,
                            summary,
                            content,
                            attr_json,
                            imp,
                            conf,
                            source_start_msg_id,
                            source_end_msg_id,
                            clean_origin,
                        )

                if subject_user_id and int(subject_user_id) > 0:
                    await conn.execute(
                        """
                        INSERT INTO user_memory_profiles (user_id, canonical_name, dossier_dirty)
                        VALUES ($1, $2, TRUE)
                        ON CONFLICT (user_id) DO UPDATE
                        SET dossier_dirty = TRUE
                        """,
                        int(subject_user_id),
                        (clean_subj_name or f"User {subject_user_id}")[:255],
                    )

                if doc_id and keywords:
                    await conn.execute(
                        "DELETE FROM memory_keyword_index WHERE document_id = $1",
                        doc_id,
                    )
                    dedup_kw: dict[str, float] = {}
                    for kw, w in keywords:
                        norm = (kw or "").strip().lower()[:128]
                        if norm:
                            dedup_kw[norm] = max(dedup_kw.get(norm, 0.0), float(w))
                    if dedup_kw:
                        await conn.executemany(
                            """
                            INSERT INTO memory_keyword_index (
                                document_id, subject_user_id, keyword_or_phrase, weight
                            )
                            VALUES ($1, $2, $3, $4)
                            """,
                            [
                                (doc_id, subject_user_id, kw, w)
                                for kw, w in dedup_kw.items()
                            ],
                        )
                return int(doc_id) if doc_id else None

    async def get_memories_for_user(self, user_id: int, limit: int = 15) -> list[dict]:
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT id, scope, subject_user_id, subject_name, category, title,
                       summary, content, attributes, importance_score,
                       COALESCE(reinforcement_count, 1) AS reinforcement_count,
                       created_at, updated_at
                FROM memory_documents
                WHERE subject_user_id = $1
                ORDER BY (importance_score + LEAST(2.0, (COALESCE(reinforcement_count, 1) - 1) * 0.45)) DESC,
                         id ASC
                LIMIT $2
                """,
                user_id,
                limit,
            )
            return [dict(r) for r in rows]

    async def retrieve_hybrid_memories(
        self,
        *,
        query_keywords: list[str],
        query_embedding: list[float] | None = None,
        focus_user_ids: list[int] | None = None,
        limit: int = 20,
    ) -> list[dict]:
        """
        Hybrid long-term memory retrieval combining:
          1. Fast weighted keyword inverted index (`memory_keyword_index`)
          2. `pgvector` 768-dim cosine similarity (`1 - (embedding <=> $1::vector)`)
          3. Subject boost for the asking user & any mentioned community members
          4. Always-on high-importance `DIRECTIVE`, `COMMUNITY_LORE`, and `PROJECT_KNOWLEDGE`
        """
        if not self.pool:
            return []

        scores_by_id: dict[int, float] = {}
        focus_set = set(focus_user_ids or [])

        async with self.pool.acquire() as conn:
            # 1. Lexical inverted index lookup (<5ms)
            if query_keywords:
                kw_rows = await conn.fetch(
                    """
                    SELECT document_id, SUM(weight) AS kw_score
                    FROM memory_keyword_index
                    WHERE keyword_or_phrase = ANY($1::text[])
                    GROUP BY document_id
                    ORDER BY kw_score DESC
                    LIMIT 30
                    """,
                    query_keywords[:60],
                )
                for r in kw_rows:
                    did = int(r["document_id"])
                    scores_by_id[did] = scores_by_id.get(did, 0.0) + float(r["kw_score"]) * 1.5

            # 2. Vector similarity lookup via pgvector
            vec_lit = self._format_vector_literal(query_embedding)
            if vec_lit and self.has_pgvector:
                vec_rows = await conn.fetch(
                    """
                    SELECT id, (1.0 - (embedding <=> $1::vector)) AS sim
                    FROM memory_documents
                    WHERE embedding IS NOT NULL
                    ORDER BY embedding <=> $1::vector ASC
                    LIMIT 25
                    """,
                    vec_lit,
                )
                for r in vec_rows:
                    did = int(r["id"])
                    sim = max(0.0, float(r["sim"] or 0.0))
                    if sim >= 0.35:
                        scores_by_id[did] = scores_by_id.get(did, 0.0) + sim * 12.0

            # 3. Persistent community directives & top lore + focused user top memories
            baseline_rows = await conn.fetch(
                """
                SELECT id, importance_score, category, subject_user_id
                FROM memory_documents
                WHERE category = 'DIRECTIVE'
                   OR (scope = 'COMMUNITY' AND importance_score >= 7.5)
                   OR (subject_user_id = ANY($1::bigint[]) AND importance_score >= 6.5)
                ORDER BY importance_score DESC, updated_at DESC
                LIMIT 20
                """,
                list(focus_set) if focus_set else [0],
            )
            for r in baseline_rows:
                did = int(r["id"])
                bonus = 6.0 if r["category"] == "DIRECTIVE" else 3.5
                if r["subject_user_id"] in focus_set:
                    bonus += 2.5
                scores_by_id[did] = scores_by_id.get(did, 0.0) + bonus

            if not scores_by_id:
                return []

            candidate_ids = sorted(
                scores_by_id.keys(), key=lambda k: scores_by_id[k], reverse=True
            )[: max(limit * 2, 30)]

            docs = await conn.fetch(
                """
                SELECT id, scope, subject_user_id, subject_name, category, title,
                       summary, content, attributes, importance_score,
                       COALESCE(reinforcement_count, 1) AS reinforcement_count, updated_at
                FROM memory_documents
                WHERE id = ANY($1::bigint[])
                """,
                candidate_ids,
            )

            ranked: list[tuple[float, dict]] = []
            for d in docs:
                did = int(d["id"])
                reinf_bonus = min(1.8, (int(d["reinforcement_count"] or 1) - 1) * 0.4)
                base = (
                    scores_by_id.get(did, 0.0)
                    + (float(d["importance_score"] or 5.0) + reinf_bonus) * 0.45
                )
                if d["subject_user_id"] in focus_set:
                    base += 2.0
                ranked.append((base, dict(d)))

            ranked.sort(key=lambda pair: pair[0], reverse=True)
            selected = [doc for _, doc in ranked[:limit]]

            if selected:
                sel_ids = [int(d["id"]) for d in selected]
                await conn.execute(
                    "UPDATE memory_documents SET last_accessed_at = CURRENT_TIMESTAMP WHERE id = ANY($1::bigint[])",
                    sel_ids,
                )
            return selected

    async def count_undigested_messages(self, chat_id: int) -> dict:
        if not self.pool:
            return {"count": 0, "oldest_ts": None}
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT COUNT(*) AS cnt, MIN(created_at) AS oldest_ts
                FROM group_chat_messages
                WHERE chat_id = $1 AND memory_digested = FALSE
                """,
                chat_id,
            )
            return {
                "count": int(row["cnt"] or 0) if row else 0,
                "oldest_ts": row["oldest_ts"] if row else None,
            }

    async def get_undigested_message_batch(
        self, chat_id: int, batch_size: int = 80
    ) -> list[dict]:
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT message_id, user_id, sender_name, sender_username, is_bot,
                       reply_to_message_id, content, created_at
                FROM group_chat_messages
                WHERE chat_id = $1 AND memory_digested = FALSE
                ORDER BY created_at ASC, message_id ASC
                LIMIT $2
                """,
                chat_id,
                batch_size,
            )
            return [dict(r) for r in rows]

    async def mark_messages_digested(self, chat_id: int, message_ids: list[int]):
        if not self.pool or not message_ids:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                UPDATE group_chat_messages
                SET memory_digested = TRUE
                WHERE chat_id = $1 AND message_id = ANY($2::bigint[])
                """,
                chat_id,
                message_ids,
            )

    async def get_unembedded_memory_documents(self, limit: int = 32) -> list[dict]:
        if not self.pool or not self.has_pgvector:
            return []
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT id, scope, subject_name, category, title, summary, content
                FROM memory_documents
                WHERE embedding IS NULL
                ORDER BY importance_score DESC, id ASC
                LIMIT $1
                """,
                limit,
            )
            return [dict(r) for r in rows]

    async def update_memory_document_embedding(
        self, doc_id: int, embedding: list[float]
    ):
        if not self.pool or not self.has_pgvector or not embedding:
            return
        vec_lit = self._format_vector_literal(embedding)
        async with self.pool.acquire() as conn:
            await conn.execute(
                "UPDATE memory_documents SET embedding = $2::vector WHERE id = $1",
                doc_id,
                vec_lit,
            )

    # =====================================================================
    # SYMM TRIAD MINI APP DATABASE METHODS
    # =====================================================================

    async def _sync_triad_catalog(self, conn) -> None:
        from triad_catalog import ALL_CARDS_LIST

        records = [
            (
                c["card_key"],
                c["card_number"],
                c["name"],
                c["theme"],
                c["rarity"],
                c["top"],
                c["right"],
                c["bottom"],
                c["left"],
                c["stat_sum"],
                c["symmetry_type"],
                c["glyph"],
                c["hue_a"],
                c["hue_b"],
                c["flavor_text"],
                int(c.get("series", 1 if c["card_number"] <= 128 else 2)),
            )
            for c in ALL_CARDS_LIST
        ]
        await conn.executemany(
            """
            INSERT INTO triad_cards_catalog (
                card_key, card_number, name, theme, rarity,
                edge_top, edge_right, edge_bottom, edge_left,
                stat_sum, symmetry_type, glyph, hue_a, hue_b, flavor_text, series
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
            ON CONFLICT (card_key) DO UPDATE SET
                card_number = EXCLUDED.card_number,
                name = EXCLUDED.name,
                theme = EXCLUDED.theme,
                rarity = EXCLUDED.rarity,
                edge_top = EXCLUDED.edge_top,
                edge_right = EXCLUDED.edge_right,
                edge_bottom = EXCLUDED.edge_bottom,
                edge_left = EXCLUDED.edge_left,
                stat_sum = EXCLUDED.stat_sum,
                symmetry_type = EXCLUDED.symmetry_type,
                glyph = EXCLUDED.glyph,
                hue_a = EXCLUDED.hue_a,
                hue_b = EXCLUDED.hue_b,
                flavor_text = EXCLUDED.flavor_text,
                series = EXCLUDED.series
            """,
            records,
        )

    async def _repair_user_deck_in_tx(self, conn, user_id: int) -> list[int]:
        """
        Ensure `user_id` always owns at least 5 cards (issuing free ★0 City Recruits if needed)
        and has a valid 5-card `deck_card_ids` array pointing to owned card instances.
        """
        from triad_catalog import CITY_RECRUIT_KEY

        owned_rows = await conn.fetch(
            """
            SELECT uc.id, uc.card_key, uc.is_foil, cc.rarity, cc.stat_sum
            FROM triad_user_cards uc
            JOIN triad_cards_catalog cc ON cc.card_key = uc.card_key
            WHERE uc.owner_user_id = $1
            ORDER BY cc.rarity DESC, uc.is_foil DESC, cc.stat_sum DESC, uc.id ASC
            """,
            user_id,
        )
        owned_ids = [int(r["id"]) for r in owned_rows]

        while len(owned_ids) < 5:
            new_id = await conn.fetchval(
                """
                INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
                VALUES ($1, $2, FALSE, 'armory_floor')
                RETURNING id
                """,
                user_id,
                CITY_RECRUIT_KEY,
            )
            owned_ids.append(int(new_id))

        owned_set = set(owned_ids)
        stats_row = await conn.fetchrow(
            "SELECT deck_card_ids FROM triad_user_stats WHERE user_id = $1",
            user_id,
        )
        cur_deck = [
            int(cid)
            for cid in ((stats_row["deck_card_ids"] if stats_row else None) or [])
            if int(cid) in owned_set
        ]
        # Deduplicate while preserving order
        seen: set[int] = set()
        valid_deck: list[int] = []
        for cid in cur_deck:
            if cid not in seen:
                seen.add(cid)
                valid_deck.append(cid)

        for cid in owned_ids:
            if len(valid_deck) >= 5:
                break
            if cid not in seen:
                seen.add(cid)
                valid_deck.append(cid)

        await conn.execute(
            """
            UPDATE triad_user_stats
            SET deck_card_ids = $2::bigint[], updated_at = CURRENT_TIMESTAMP
            WHERE user_id = $1
            """,
            user_id,
            valid_deck[:5],
        )
        return valid_deck[:5]

    async def ensure_triad_user_initialized(
        self,
        user_id: int,
        display_name: str | None = None,
        username: str | None = None,
    ) -> dict:
        """
        Ensure `user_id` exists in `users` & `triad_user_stats`, grant the 8-card Starter Kit
        on first launch, and return full collection, active 5-card deck, stats, and CXP balance.
        """
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        from triad_catalog import roll_starter_card_keys

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO users (user_id, display_name, username)
                    VALUES ($1, $2, $3)
                    ON CONFLICT (user_id) DO UPDATE SET
                        display_name = COALESCE(EXCLUDED.display_name, users.display_name),
                        username = COALESCE(EXCLUDED.username, users.username)
                    """,
                    user_id,
                    (display_name or "")[:255] or None,
                    (username or "").lstrip("@")[:255] or None,
                )
                await conn.execute(
                    """
                    INSERT INTO triad_user_stats (user_id)
                    VALUES ($1)
                    ON CONFLICT (user_id) DO NOTHING
                    """,
                    user_id,
                )
                st = await conn.fetchrow(
                    "SELECT * FROM triad_user_stats WHERE user_id = $1 FOR UPDATE",
                    user_id,
                )
                just_granted_starter = False
                if not st["starter_claimed"]:
                    starter_keys = roll_starter_card_keys()
                    inserted_ids: list[int] = []
                    for c_key in starter_keys:
                        cid = await conn.fetchval(
                            """
                            INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
                            VALUES ($1, $2, FALSE, 'starter')
                            RETURNING id
                            """,
                            user_id,
                            c_key,
                        )
                        inserted_ids.append(int(cid))
                    # Put the 2 Uncommons + first 3 Commons into initial 5-card active deck
                    init_deck = inserted_ids[-2:] + inserted_ids[:3]
                    await conn.execute(
                        """
                        UPDATE triad_user_stats
                        SET starter_claimed = TRUE,
                            deck_card_ids = $2::bigint[],
                            updated_at = CURRENT_TIMESTAMP
                        WHERE user_id = $1
                        """,
                        user_id,
                        init_deck,
                    )
                    just_granted_starter = True

                deck_ids = await self._repair_user_deck_in_tx(conn, user_id)
                u_row = await conn.fetchrow(
                    "SELECT user_id, display_name, username, cxp FROM users WHERE user_id = $1",
                    user_id,
                )
                st_after = await conn.fetchrow(
                    "SELECT * FROM triad_user_stats WHERE user_id = $1",
                    user_id,
                )
                card_rows = await conn.fetch(
                    """
                    SELECT uc.id AS instance_id, uc.card_key, uc.is_foil, uc.acquired_via,
                           uc.stolen_from_user_id, uc.stolen_count, uc.created_at,
                           prev_u.display_name AS stolen_from_name,
                           prev_u.username AS stolen_from_username
                    FROM triad_user_cards uc
                    LEFT JOIN users prev_u ON prev_u.user_id = uc.stolen_from_user_id
                    WHERE uc.owner_user_id = $1
                    ORDER BY uc.id ASC
                    """,
                    user_id,
                )

                return {
                    "ok": True,
                    "just_granted_starter": just_granted_starter,
                    "user": dict(u_row) if u_row else {"user_id": user_id, "cxp": 0},
                    "stats": dict(st_after),
                    "deck_card_ids": deck_ids,
                    "cards": [dict(r) for r in card_rows],
                }

    async def save_triad_deck(self, user_id: int, card_instance_ids: list[int]) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}
        clean_ids = [int(x) for x in card_instance_ids]
        if len(clean_ids) != 5 or len(set(clean_ids)) != 5:
            return {"ok": False, "reason": "must_pick_5_unique_cards"}

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                owned = await conn.fetch(
                    """
                    SELECT id FROM triad_user_cards
                    WHERE owner_user_id = $1 AND id = ANY($2::bigint[])
                    """,
                    user_id,
                    clean_ids,
                )
                if len(owned) != 5:
                    return {"ok": False, "reason": "cards_not_owned"}

                # Also reject editing deck if user is currently locked inside a live/claiming PvP match
                active_m = await conn.fetchval(
                    """
                    SELECT id FROM triad_matches
                    WHERE (challenger_id = $1 OR opponent_id = $1)
                      AND status IN ('active', 'claiming')
                    LIMIT 1
                    """,
                    user_id,
                )
                await conn.execute(
                    """
                    UPDATE triad_user_stats
                    SET deck_card_ids = $2::bigint[], updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    """,
                    user_id,
                    clean_ids,
                )
                return {
                    "ok": True,
                    "deck_card_ids": clean_ids,
                    "note": "applies_next_match" if active_m else None,
                }

    async def get_hydrated_user_deck(self, user_id: int) -> list[dict]:
        """Fetch and hydrate a user's active 5-card match hand."""
        from triad_engine import hydrate_hand_card

        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                deck_ids = await self._repair_user_deck_in_tx(conn, user_id)
                rows = await conn.fetch(
                    """
                    SELECT id, card_key, is_foil
                    FROM triad_user_cards
                    WHERE owner_user_id = $1 AND id = ANY($2::bigint[])
                    """,
                    user_id,
                    deck_ids,
                )
                by_id = {int(r["id"]): r for r in rows}
                return [
                    hydrate_hand_card(cid, by_id[cid]["card_key"], by_id[cid]["is_foil"])
                    for cid in deck_ids
                    if cid in by_id
                ]

    async def buy_triad_pack(self, user_id: int, pack_type: str) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        from triad_catalog import PACK_CATALOG, roll_pack_cards

        if pack_type not in PACK_CATALOG:
            return {"ok": False, "reason": "invalid_pack"}

        pack_cfg = PACK_CATALOG[pack_type]
        cost = int(pack_cfg["cost_cxp"])
        utc_date = datetime.now(timezone.utc).date()

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                u_row = await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE",
                    user_id,
                )
                cur_cxp = int((u_row["cxp"] or 0) if u_row else 0)
                if cur_cxp < cost:
                    return {
                        "ok": False,
                        "reason": "insufficient_cxp",
                        "current_cxp": cur_cxp,
                        "required_cxp": cost,
                    }

                st = await conn.fetchrow(
                    "SELECT vault_pity FROM triad_user_stats WHERE user_id = $1 FOR UPDATE",
                    user_id,
                )
                cur_pity = int((st["vault_pity"] or 0) if st else 0)
                pulled_tuples, new_pity = roll_pack_cards(pack_type, cur_pity)

                pulled_cards: list[dict] = []
                for c_key, is_foil in pulled_tuples:
                    row = await conn.fetchrow(
                        """
                        INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
                        VALUES ($1, $2, $3, $4)
                        RETURNING id AS instance_id, card_key, is_foil, acquired_via, stolen_count, created_at
                        """,
                        user_id,
                        c_key,
                        is_foil,
                        f"pack_{pack_type}",
                    )
                    pulled_cards.append(dict(row))

                _, new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    user_id,
                    -cost,
                    utc_date,
                    category="triad",
                    sub_type="pack_purchase",
                    metadata={
                        "pack_type": pack_type,
                        "cost_cxp": cost,
                        "cards": [p["card_key"] for p in pulled_cards],
                    },
                )
                await conn.execute(
                    """
                    UPDATE triad_user_stats
                    SET packs_opened = packs_opened + 1,
                        vault_pity = $2,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    """,
                    user_id,
                    new_pity,
                )
                return {
                    "ok": True,
                    "pack_type": pack_type,
                    "cost_cxp": cost,
                    "new_cxp": new_cxp,
                    "vault_pity": new_pity,
                    "pulled_cards": pulled_cards,
                }

    async def scrap_triad_card(self, user_id: int, card_instance_id: int) -> dict:
        """Scrap an extra non-Recruit card (provided player owns >= 6 cards and isn't in an active match)."""
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        from triad_catalog import CARDS_BY_KEY, FOIL_SCRAP_MULTIPLIER, SCRAP_CXP_BY_RARITY

        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", user_id
                )
                active_m = await conn.fetchval(
                    """
                    SELECT id FROM triad_matches
                    WHERE (challenger_id = $1 OR opponent_id = $1)
                      AND status IN ('open', 'active', 'claiming')
                    LIMIT 1
                    """,
                    user_id,
                )
                if active_m:
                    return {"ok": False, "reason": "in_active_or_open_match"}

                total_cnt = await conn.fetchval(
                    "SELECT COUNT(*) FROM triad_user_cards WHERE owner_user_id = $1",
                    user_id,
                )
                if (total_cnt or 0) <= 5:
                    return {"ok": False, "reason": "min_5_cards_required"}

                c_row = await conn.fetchrow(
                    """
                    SELECT id, card_key, is_foil
                    FROM triad_user_cards
                    WHERE id = $1 AND owner_user_id = $2
                    FOR UPDATE
                    """,
                    card_instance_id,
                    user_id,
                )
                if not c_row:
                    return {"ok": False, "reason": "card_not_found"}

                cat = CARDS_BY_KEY.get(c_row["card_key"])
                rarity = int(cat["rarity"]) if cat else 0
                if rarity <= 0:
                    return {"ok": False, "reason": "cannot_scrap_recruit"}

                refund = SCRAP_CXP_BY_RARITY.get(rarity, 45)
                if c_row["is_foil"]:
                    refund = int(round(refund * FOIL_SCRAP_MULTIPLIER))

                await conn.execute(
                    "DELETE FROM triad_user_cards WHERE id = $1", card_instance_id
                )
                await conn.execute(
                    """
                    UPDATE triad_user_stats
                    SET cards_scrapped = cards_scrapped + 1, updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    """,
                    user_id,
                )
                deck_ids = await self._repair_user_deck_in_tx(conn, user_id)
                _, new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    user_id,
                    refund,
                    utc_date,
                    category="triad",
                    sub_type="card_scrap",
                    metadata={"card_key": c_row["card_key"], "refund_cxp": refund},
                )
                return {
                    "ok": True,
                    "scrapped_instance_id": card_instance_id,
                    "refund_cxp": refund,
                    "new_cxp": new_cxp,
                    "deck_card_ids": deck_ids,
                }

    async def fuse_triad_duplicates(self, user_id: int, card_key: str) -> dict:
        """
        Symmetrize Fusion: Fuse 3 owned copies of `card_key` into 1 Prismatic Foil copy of `card_key`
        PLUS 1 bonus random card of `min(5, rarity + 1)`!
        """
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        import random as _rnd
        from triad_catalog import CARDS_BY_KEY, CARDS_BY_RARITY, FUSION_COST_BY_RARITY

        cat = CARDS_BY_KEY.get(card_key)
        if not cat or int(cat["rarity"]) <= 0:
            return {"ok": False, "reason": "invalid_card"}

        rarity = int(cat["rarity"])
        fusion_fee = int(FUSION_COST_BY_RARITY.get(rarity, 250))
        utc_date = datetime.now(timezone.utc).date()

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                u_row = await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE",
                    user_id,
                )
                cur_cxp = int((u_row["cxp"] or 0) if u_row else 0)
                if cur_cxp < fusion_fee:
                    return {
                        "ok": False,
                        "reason": "insufficient_cxp",
                        "current_cxp": cur_cxp,
                        "required_cxp": fusion_fee,
                    }

                active_m = await conn.fetchval(
                    """
                    SELECT id FROM triad_matches
                    WHERE (challenger_id = $1 OR opponent_id = $1)
                      AND status IN ('open', 'active', 'claiming')
                    LIMIT 1
                    """,
                    user_id,
                )
                if active_m:
                    return {"ok": False, "reason": "in_active_or_open_match"}

                copies = await conn.fetch(
                    """
                    SELECT id, is_foil FROM triad_user_cards
                    WHERE owner_user_id = $1 AND card_key = $2
                    ORDER BY is_foil ASC, id ASC
                    FOR UPDATE
                    """,
                    user_id,
                    card_key,
                )
                if len(copies) < 3:
                    return {"ok": False, "reason": "need_3_copies"}

                total_cnt = await conn.fetchval(
                    "SELECT COUNT(*) FROM triad_user_cards WHERE owner_user_id = $1",
                    user_id,
                )
                # Consuming 3 and creating 2 reduces total cards by 1 -> ensure total_cnt - 1 >= 5
                if (total_cnt or 0) - 1 < 5:
                    return {"ok": False, "reason": "min_5_cards_required"}

                consume_ids = [int(r["id"]) for r in copies[:3]]
                await conn.execute(
                    "DELETE FROM triad_user_cards WHERE id = ANY($1::bigint[])",
                    consume_ids,
                )

                foil_row = await conn.fetchrow(
                    """
                    INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
                    VALUES ($1, $2, TRUE, 'fusion_foil')
                    RETURNING id AS instance_id, card_key, is_foil, acquired_via, stolen_count, created_at
                    """,
                    user_id,
                    card_key,
                )

                next_tier = min(5, int(cat["rarity"]) + 1)
                bonus_card = _rnd.choice(CARDS_BY_RARITY[next_tier])
                bonus_row = await conn.fetchrow(
                    """
                    INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
                    VALUES ($1, $2, $3, 'fusion_upgrade')
                    RETURNING id AS instance_id, card_key, is_foil, acquired_via, stolen_count, created_at
                    """,
                    user_id,
                    bonus_card["card_key"],
                    _rnd.random() < 0.15,
                )
                _, new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    user_id,
                    -fusion_fee,
                    utc_date,
                    category="triad",
                    sub_type="card_fusion",
                    metadata={
                        "card_key": card_key,
                        "rarity": rarity,
                        "fee_cxp": fusion_fee,
                        "bonus_card_key": bonus_card["card_key"],
                    },
                )
                await conn.execute(
                    """
                    UPDATE triad_user_stats
                    SET cards_fused = cards_fused + 1, updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    """,
                    user_id,
                )

                deck_ids = await self._repair_user_deck_in_tx(conn, user_id)
                return {
                    "ok": True,
                    "fee_cxp": fusion_fee,
                    "new_cxp": new_cxp,
                    "consumed_ids": consume_ids,
                    "created_cards": [dict(foil_row), dict(bonus_row)],
                    "deck_card_ids": deck_ids,
                }

    async def buy_or_equip_triad_cosmetic(
        self, user_id: int, kind: str, item_key: str
    ) -> dict:
        """Purchase (if not yet unlocked) and equip a Symm Triad Board Skin or Deck Color."""
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        from triad_catalog import TRIAD_BOARD_SKIN_BY_KEY, TRIAD_DECK_COLOR_BY_KEY

        if kind == "board":
            catalog_item = TRIAD_BOARD_SKIN_BY_KEY.get(item_key)
            equip_col = "equipped_board_skin"
            unlock_col = "unlocked_board_skins"
            default_key = "obsidian_nexus"
        elif kind == "deck":
            catalog_item = TRIAD_DECK_COLOR_BY_KEY.get(item_key)
            equip_col = "equipped_deck_color"
            unlock_col = "unlocked_deck_colors"
            default_key = "cyber_cyan"
        else:
            return {"ok": False, "reason": "invalid_cosmetic_kind"}

        if not catalog_item:
            return {"ok": False, "reason": "invalid_cosmetic_key"}

        cost = int(catalog_item.get("cost") or 0)
        utc_date = datetime.now(timezone.utc).date()

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                u_row = await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", user_id
                )
                cur_cxp = int((u_row["cxp"] or 0) if u_row else 0)
                st_row = await conn.fetchrow(
                    "SELECT * FROM triad_user_stats WHERE user_id = $1 FOR UPDATE",
                    user_id,
                )
                if not st_row:
                    return {"ok": False, "reason": "user_not_initialized"}

                unlocked = list(st_row[unlock_col] or [default_key])
                if default_key not in unlocked:
                    unlocked.insert(0, default_key)

                purchased = False
                new_cxp = cur_cxp
                if item_key not in unlocked:
                    if cost > 0 and cur_cxp < cost:
                        return {
                            "ok": False,
                            "reason": "insufficient_cxp",
                            "current_cxp": cur_cxp,
                            "required_cxp": cost,
                        }
                    if cost > 0:
                        _, new_cxp = await self._adjust_cxp_in_tx(
                            conn,
                            user_id,
                            -cost,
                            utc_date,
                            category="triad",
                            sub_type="cosmetic_purchase",
                            metadata={
                                "kind": kind,
                                "item_key": item_key,
                                "name": catalog_item["name"],
                                "cost_cxp": cost,
                            },
                        )
                    unlocked.append(item_key)
                    purchased = True

                st_after = await conn.fetchrow(
                    f"""
                    UPDATE triad_user_stats
                    SET {equip_col} = $2,
                        {unlock_col} = $3::text[],
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    RETURNING *
                    """,
                    user_id,
                    item_key,
                    unlocked,
                )
                return {
                    "ok": True,
                    "purchased": purchased,
                    "kind": kind,
                    "item_key": item_key,
                    "cost_cxp": cost if purchased else 0,
                    "new_cxp": new_cxp,
                    "stats": dict(st_after),
                }

    async def get_triad_story_state(self, user_id: int) -> list[dict]:
        """Return all 6 Symm Triad Story Campaign chapters hydrated with user progress & unlock states."""
        from triad_catalog import CARDS_BY_KEY, STORY_STAGES_ORDERED, TRIAD_STORY_CHAPTERS

        prog_map: dict[str, dict] = {}
        claim_map: dict[int, dict] = {}
        if self.pool:
            async with self.pool.acquire() as conn:
                p_rows = await conn.fetch(
                    """
                    SELECT stage_key, wins, attempts, first_cleared_at
                    FROM triad_story_progress
                    WHERE user_id = $1
                    """,
                    user_id,
                )
                prog_map = {r["stage_key"]: dict(r) for r in p_rows}
                c_rows = await conn.fetch(
                    """
                    SELECT chapter_num, play_bonus_claimed, clear_bonus_claimed
                    FROM triad_story_chapter_claims
                    WHERE user_id = $1
                    """,
                    user_id,
                )
                claim_map = {int(r["chapter_num"]): dict(r) for r in c_rows}

        unlocked_stages: dict[str, bool] = {}
        for idx, st_def in enumerate(STORY_STAGES_ORDERED):
            sk = st_def["stage_key"]
            if idx == 0:
                unlocked_stages[sk] = True
            else:
                prev_sk = STORY_STAGES_ORDERED[idx - 1]["stage_key"]
                prev_wins = int((prog_map.get(prev_sk) or {}).get("wins") or 0)
                unlocked_stages[sk] = prev_wins >= 1

        def _hydrate_bonus_card(tup: tuple[str, bool] | None) -> dict | None:
            if not tup:
                return None
            ck, is_foil = tup
            cat = CARDS_BY_KEY.get(ck) or {}
            return {
                "card_key": ck,
                "is_foil": bool(is_foil),
                "name": cat.get("name", ck),
                "rarity": int(cat.get("rarity") or 1),
                "glyph": cat.get("glyph", "🃏"),
            }

        chapters_out: list[dict] = []
        for ch in TRIAD_STORY_CHAPTERS:
            c_num = int(ch["chapter_num"])
            cl = claim_map.get(c_num) or {}
            stages_out: list[dict] = []
            for st in ch["stages"]:
                sk = st["stage_key"]
                pr = prog_map.get(sk) or {}
                wins = int(pr.get("wins") or 0)
                attempts = int(pr.get("attempts") or 0)
                stages_out.append(
                    {
                        "stage_key": sk,
                        "chapter_num": c_num,
                        "stage_num": int(st["stage_num"]),
                        "title": st["title"],
                        "opponent_name": st["opponent_name"],
                        "avatar": st["avatar"],
                        "is_boss": bool(st.get("is_boss")),
                        "anomaly": st["anomaly"],
                        "ai_difficulty": st["ai_difficulty"],
                        "intro": st["intro"],
                        "deck": list(st["deck"]),
                        "foil_indices": list(st.get("foil_indices") or []),
                        "first_clear_cxp": int(st["first_clear_cxp"]),
                        "replay_cxp": int(st["replay_cxp"]),
                        "first_clear_card": _hydrate_bonus_card(st.get("first_clear_card")),
                        "unlocked": bool(unlocked_stages.get(sk, False)),
                        "wins": wins,
                        "attempts": attempts,
                        "cleared": wins >= 1,
                    }
                )
            chapters_out.append(
                {
                    "chapter_num": c_num,
                    "key": ch["key"],
                    "title": ch["title"],
                    "badge": ch["badge"],
                    "subtitle": ch["subtitle"],
                    "description": ch["description"],
                    "clear_bonus_cxp": int(ch["clear_bonus_cxp"]),
                    "play_bonus_cards": [
                        _hydrate_bonus_card(t) for t in (ch.get("play_bonus_cards") or [])
                    ],
                    "clear_bonus_cards": [
                        _hydrate_bonus_card(t) for t in (ch.get("clear_bonus_cards") or [])
                    ],
                    "play_bonus_claimed": bool(cl.get("play_bonus_claimed", False)),
                    "clear_bonus_claimed": bool(cl.get("clear_bonus_claimed", False)),
                    "unlocked": bool(stages_out[0]["unlocked"]) if stages_out else False,
                    "completed": all(s["cleared"] for s in stages_out),
                    "cleared_count": sum(1 for s in stages_out if s["cleared"]),
                    "total_stages": len(stages_out),
                    "stages": stages_out,
                }
            )
        return chapters_out

    async def _validate_and_hydrate_selected_hand_in_tx(
        self, conn, user_id: int, card_instance_ids: list[int] | None
    ) -> tuple[list[dict] | None, dict, str | None]:
        """
        Validate that `card_instance_ids` contains 5 distinct cards owned by `user_id`
        (explicitly selected for this match — never falling back to a preselected deck!),
        returning `(hydrated_hand, user_cosmetics, error_reason)`.
        """
        from triad_engine import hydrate_hand_card

        await self._repair_user_deck_in_tx(conn, user_id)
        if not card_instance_ids or len(card_instance_ids) != 5:
            return None, {}, "must_select_5_cards"
        clean_ids = [int(x) for x in card_instance_ids]
        if len(set(clean_ids)) != 5:
            return None, {}, "must_select_5_cards"

        c_rows = await conn.fetch(
            """
            SELECT id, card_key, is_foil
            FROM triad_user_cards
            WHERE owner_user_id = $1 AND id = ANY($2::bigint[])
            """,
            user_id,
            clean_ids,
        )
        by_id = {int(r["id"]): r for r in c_rows}
        if len(by_id) != 5:
            return None, {}, "cards_not_owned"

        hand = [
            hydrate_hand_card(cid, by_id[cid]["card_key"], by_id[cid]["is_foil"])
            for cid in clean_ids
        ]
        st_row = await conn.fetchrow(
            """
            SELECT equipped_board_skin, equipped_deck_color
            FROM triad_user_stats
            WHERE user_id = $1
            """,
            user_id,
        )
        cosmetics = {
            "board_skin": (st_row["equipped_board_skin"] if st_row and st_row["equipped_board_skin"] else "obsidian_nexus"),
            "deck_color": (st_row["equipped_deck_color"] if st_row and st_row["equipped_deck_color"] else "cyber_cyan"),
        }
        return hand, cosmetics, None

    async def create_triad_match(
        self,
        *,
        challenger_id: int,
        challenger_name: str,
        card_instance_ids: list[int] | None = None,
        mode: str = "pvp",
        npc_difficulty: str | None = None,
        anomaly: str | None = None,
        story_stage_key: str | None = None,
        target_opponent_id: int | None = None,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        from triad_catalog import (
            CARDS_BY_KEY,
            STORY_CHAPTER_BY_NUM,
            STORY_STAGE_BY_KEY,
            STORY_STAGES_ORDERED,
        )
        from triad_engine import (
            ANOMALY_DEFINITIONS,
            build_npc_hand,
            build_story_hand,
            create_initial_match_state,
            roll_board_anomaly,
        )

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                existing = await conn.fetchrow(
                    """
                    SELECT id, status, mode FROM triad_matches
                    WHERE (challenger_id = $1 OR opponent_id = $1)
                      AND status IN ('open', 'active', 'claiming')
                    ORDER BY id DESC LIMIT 1
                    """,
                    challenger_id,
                )
                if existing:
                    return {
                        "ok": False,
                        "reason": "already_in_match",
                        "match_id": int(existing["id"]),
                        "status": existing["status"],
                    }

                hand_a, cos_a, err = await self._validate_and_hydrate_selected_hand_in_tx(
                    conn, challenger_id, card_instance_ids
                )
                if err or not hand_a:
                    return {"ok": False, "reason": err or "must_select_5_cards"}

                now_utc = datetime.now(timezone.utc)

                if mode == "story":
                    stage = STORY_STAGE_BY_KEY.get((story_stage_key or "").strip())
                    if not stage:
                        return {"ok": False, "reason": "invalid_story_stage"}
                    st_idx = next(
                        (
                            i
                            for i, s in enumerate(STORY_STAGES_ORDERED)
                            if s["stage_key"] == stage["stage_key"]
                        ),
                        0,
                    )
                    if st_idx > 0:
                        prev_key = STORY_STAGES_ORDERED[st_idx - 1]["stage_key"]
                        prev_wins = await conn.fetchval(
                            """
                            SELECT wins FROM triad_story_progress
                            WHERE user_id = $1 AND stage_key = $2
                            """,
                            challenger_id,
                            prev_key,
                        )
                        if int(prev_wins or 0) < 1:
                            return {"ok": False, "reason": "story_stage_locked"}

                    ch_num = int(stage["chapter_num"])
                    chapter = STORY_CHAPTER_BY_NUM[ch_num]
                    await conn.execute(
                        """
                        INSERT INTO triad_story_chapter_claims (user_id, chapter_num)
                        VALUES ($1, $2)
                        ON CONFLICT (user_id, chapter_num) DO NOTHING
                        """,
                        challenger_id,
                        ch_num,
                    )
                    claim_row = await conn.fetchrow(
                        """
                        SELECT play_bonus_claimed FROM triad_story_chapter_claims
                        WHERE user_id = $1 AND chapter_num = $2
                        FOR UPDATE
                        """,
                        challenger_id,
                        ch_num,
                    )
                    chapter_play_bonus_cards: list[dict] = []
                    if claim_row and not claim_row["play_bonus_claimed"]:
                        for ck, is_foil in chapter.get("play_bonus_cards") or []:
                            ins = await conn.fetchrow(
                                """
                                INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
                                VALUES ($1, $2, $3, $4)
                                RETURNING id AS instance_id, card_key, is_foil, acquired_via, stolen_count, created_at
                                """,
                                challenger_id,
                                ck,
                                bool(is_foil),
                                f"story_ch{ch_num}_play",
                            )
                            cat = CARDS_BY_KEY.get(ck) or {}
                            d = dict(ins)
                            d["name"] = cat.get("name", ck)
                            d["rarity"] = int(cat.get("rarity") or 1)
                            d["glyph"] = cat.get("glyph", "🃏")
                            chapter_play_bonus_cards.append(d)
                        await conn.execute(
                            """
                            UPDATE triad_story_chapter_claims
                            SET play_bonus_claimed = TRUE, updated_at = CURRENT_TIMESTAMP
                            WHERE user_id = $1 AND chapter_num = $2
                            """,
                            challenger_id,
                            ch_num,
                        )

                    prog_row = await conn.fetchrow(
                        """
                        INSERT INTO triad_story_progress (user_id, stage_key, chapter_num, stage_num, attempts)
                        VALUES ($1, $2, $3, $4, 1)
                        ON CONFLICT (user_id, stage_key) DO UPDATE SET
                            attempts = triad_story_progress.attempts + 1,
                            last_played_at = CURRENT_TIMESTAMP
                        RETURNING wins, attempts
                        """,
                        challenger_id,
                        stage["stage_key"],
                        ch_num,
                        int(stage["stage_num"]),
                    )

                    hand_b = build_story_hand(stage["stage_key"])
                    chosen_anomaly = stage["anomaly"]
                    diff = stage["ai_difficulty"]
                    cosmetics = {
                        "A": cos_a,
                        "B": {
                            "board_skin": "obsidian_nexus",
                            "deck_color": "boss_crimson" if stage.get("is_boss") else "cyber_cyan",
                        },
                    }
                    story_meta = {
                        "stage_key": stage["stage_key"],
                        "chapter_num": ch_num,
                        "chapter_title": chapter["title"],
                        "stage_num": int(stage["stage_num"]),
                        "title": stage["title"],
                        "opponent_name": stage["opponent_name"],
                        "avatar": stage["avatar"],
                        "is_boss": bool(stage.get("is_boss")),
                        "intro": stage["intro"],
                        "first_clear_cxp": int(stage["first_clear_cxp"]),
                        "replay_cxp": int(stage["replay_cxp"]),
                        "was_already_cleared": int(prog_row["wins"] or 0) >= 1,
                        "chapter_play_bonus_cards": chapter_play_bonus_cards,
                    }
                    init_state = create_initial_match_state(
                        hand_a,
                        hand_b,
                        anomaly=chosen_anomaly,
                        cosmetics=cosmetics,
                        story_meta=story_meta,
                    )
                    m_row = await conn.fetchrow(
                        """
                        INSERT INTO triad_matches (
                            mode, npc_difficulty, story_stage_key, challenger_id, challenger_name,
                            opponent_id, opponent_name, status, anomaly, match_state, turn_deadline_at
                        )
                        VALUES ('story', $1, $2, $3, $4, 0, $5, 'active', $6, $7::jsonb, $8)
                        RETURNING *
                        """,
                        diff,
                        stage["stage_key"],
                        challenger_id,
                        challenger_name[:255],
                        stage["opponent_name"][:255],
                        chosen_anomaly,
                        json.dumps(init_state, default=str),
                        now_utc + timedelta(seconds=45),
                    )
                    return {
                        "ok": True,
                        "match": dict(m_row),
                        "chapter_play_bonus_cards": chapter_play_bonus_cards,
                    }

                chosen_anomaly = (
                    anomaly
                    if (anomaly and anomaly in ANOMALY_DEFINITIONS)
                    else roll_board_anomaly()
                )

                if mode == "practice":
                    diff = npc_difficulty if npc_difficulty in ("casual", "tactician", "architect") else "tactician"
                    hand_b = build_npc_hand(diff)
                    cosmetics = {
                        "A": cos_a,
                        "B": {"board_skin": "obsidian_nexus", "deck_color": "cyber_cyan"},
                    }
                    init_state = create_initial_match_state(
                        hand_a, hand_b, anomaly=chosen_anomaly, cosmetics=cosmetics
                    )
                    npc_names = {
                        "casual": "City Cadet Bot",
                        "tactician": "Harmonic Tactician Bot",
                        "architect": "Grandmaster Architect Bot",
                    }
                    m_row = await conn.fetchrow(
                        """
                        INSERT INTO triad_matches (
                            mode, npc_difficulty, challenger_id, challenger_name,
                            opponent_id, opponent_name, status, anomaly, match_state, turn_deadline_at
                        )
                        VALUES ('practice', $1, $2, $3, 0, $4, 'active', $5, $6::jsonb, $7)
                        RETURNING *
                        """,
                        diff,
                        challenger_id,
                        challenger_name[:255],
                        npc_names[diff],
                        chosen_anomaly,
                        json.dumps(init_state),
                        now_utc + timedelta(seconds=45),
                    )
                    return {"ok": True, "match": dict(m_row)}

                # PvP Open Invite / Direct Challenge
                lobby_state = {
                    "anomaly": chosen_anomaly,
                    "best_of": 3,
                    "challenger_hand": hand_a,
                    "challenger_card_ids": [int(c["instance_id"]) for c in hand_a],
                    "challenger_cosmetics": cos_a,
                }
                m_row = await conn.fetchrow(
                    """
                    INSERT INTO triad_matches (
                        mode, challenger_id, challenger_name, target_opponent_id,
                        status, anomaly, match_state
                    )
                    VALUES ('pvp', $1, $2, $3, 'open', $4, $5::jsonb)
                    RETURNING *
                    """,
                    challenger_id,
                    challenger_name[:255],
                    target_opponent_id,
                    chosen_anomaly,
                    json.dumps(lobby_state),
                )
                return {"ok": True, "match": dict(m_row)}

    async def set_triad_match_group_message(
        self, match_id: int, group_message_id: int, group_thread_id: int | None = None
    ) -> None:
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                UPDATE triad_matches
                SET group_message_id = $2, group_thread_id = $3
                WHERE id = $1
                """,
                match_id,
                group_message_id,
                group_thread_id,
            )

    async def cancel_open_triad_match(self, match_id: int, user_id: int) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                row = await conn.fetchrow(
                    "SELECT * FROM triad_matches WHERE id = $1 FOR UPDATE", match_id
                )
                if not row:
                    return {"ok": False, "reason": "not_found"}
                if row["challenger_id"] != user_id:
                    return {"ok": False, "reason": "not_challenger"}
                if row["status"] != "open":
                    return {"ok": False, "reason": "not_open"}
                await conn.execute(
                    """
                    UPDATE triad_matches
                    SET status = 'cancelled', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                    WHERE id = $1
                    """,
                    match_id,
                )
                return {"ok": True, "match": dict(row)}

    async def join_triad_match(
        self,
        match_id: int,
        opponent_id: int,
        opponent_name: str,
        card_instance_ids: list[int] | None = None,
    ) -> dict:
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        from triad_engine import create_initial_match_state

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                row = await conn.fetchrow(
                    "SELECT * FROM triad_matches WHERE id = $1 FOR UPDATE", match_id
                )
                if not row:
                    return {"ok": False, "reason": "not_found"}
                if row["status"] != "open":
                    return {"ok": False, "reason": "match_not_open", "status": row["status"]}
                if int(row["challenger_id"]) == int(opponent_id):
                    return {"ok": False, "reason": "cannot_join_own_match"}
                if row["target_opponent_id"] and int(row["target_opponent_id"]) != int(opponent_id):
                    return {"ok": False, "reason": "reserved_for_another_player"}

                existing_other = await conn.fetchval(
                    """
                    SELECT id FROM triad_matches
                    WHERE id != $1
                      AND (challenger_id = $2 OR opponent_id = $2)
                      AND status IN ('active', 'claiming')
                    LIMIT 1
                    """,
                    match_id,
                    opponent_id,
                )
                if existing_other:
                    return {
                        "ok": False,
                        "reason": "already_in_active_match",
                        "match_id": int(existing_other),
                    }

                hand_b, cos_b, err_b = await self._validate_and_hydrate_selected_hand_in_tx(
                    conn, int(opponent_id), card_instance_ids
                )
                if err_b or not hand_b:
                    return {"ok": False, "reason": err_b or "must_select_5_cards"}

                # Cancel any stale open invite the joining player had open
                await conn.execute(
                    """
                    UPDATE triad_matches
                    SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
                    WHERE challenger_id = $1 AND status = 'open' AND id != $2
                    """,
                    opponent_id,
                    match_id,
                )

                lobby_state = (
                    json.loads(row["match_state"])
                    if isinstance(row["match_state"], str)
                    else dict(row["match_state"] or {})
                )
                c_ids = lobby_state.get("challenger_card_ids") or [
                    int(c["instance_id"])
                    for c in (lobby_state.get("challenger_hand") or [])
                ]
                hand_a, cos_a, err_a = await self._validate_and_hydrate_selected_hand_in_tx(
                    conn, int(row["challenger_id"]), c_ids
                )
                if err_a or not hand_a:
                    return {"ok": False, "reason": "challenger_hand_invalid"}

                cosmetics = {
                    "A": lobby_state.get("challenger_cosmetics") or cos_a,
                    "B": cos_b,
                }
                init_state = create_initial_match_state(
                    hand_a, hand_b, anomaly=row["anomaly"], cosmetics=cosmetics
                )
                deadline = datetime.now(timezone.utc) + timedelta(seconds=45)
                updated = await conn.fetchrow(
                    """
                    UPDATE triad_matches
                    SET opponent_id = $2,
                        opponent_name = $3,
                        status = 'active',
                        match_state = $4::jsonb,
                        turn_deadline_at = $5,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = $1
                    RETURNING *
                    """,
                    match_id,
                    opponent_id,
                    opponent_name[:255],
                    json.dumps(init_state),
                    deadline,
                )
                return {"ok": True, "match": dict(updated)}

    async def get_triad_match(self, match_id: int) -> dict | None:
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT * FROM triad_matches WHERE id = $1", match_id
            )
            return dict(row) if row else None

    async def get_user_active_triad_match(self, user_id: int) -> dict | None:
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT * FROM triad_matches
                WHERE (challenger_id = $1 OR opponent_id = $1)
                  AND status IN ('open', 'active', 'claiming')
                ORDER BY
                    CASE status WHEN 'claiming' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
                    id DESC
                LIMIT 1
                """,
                user_id,
            )
            return dict(row) if row else None

    async def list_open_triad_matches(self, limit: int = 20) -> list[dict]:
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            # Auto-expire abandoned open invites older than 2 hours
            await conn.execute(
                """
                UPDATE triad_matches
                SET status = 'expired', updated_at = CURRENT_TIMESTAMP
                WHERE status = 'open' AND created_at < (CURRENT_TIMESTAMP - INTERVAL '2 hours')
                """
            )
            rows = await conn.fetch(
                """
                SELECT id, mode, challenger_id, challenger_name, target_opponent_id,
                       status, anomaly, created_at
                FROM triad_matches
                WHERE status = 'open'
                ORDER BY created_at DESC
                LIMIT $1
                """,
                limit,
            )
            return [dict(r) for r in rows]

    async def save_triad_match_progress(
        self,
        match_id: int,
        new_state: dict,
        *,
        status: str = "active",
        winner_id: int | None = None,
        is_draw: bool = False,
        turn_deadline_at: datetime | None = None,
        claim_deadline_at: datetime | None = None,
    ) -> dict | None:
        if not self.pool:
            return None
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                UPDATE triad_matches
                SET match_state = $2::jsonb,
                    status = $3,
                    winner_id = $4,
                    is_draw = $5,
                    turn_deadline_at = $6,
                    claim_deadline_at = $7,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $1
                RETURNING *
                """,
                match_id,
                json.dumps(new_state),
                status,
                winner_id,
                is_draw,
                turn_deadline_at,
                claim_deadline_at,
            )
            return dict(row) if row else None

    async def settle_triad_match(
        self,
        match_id: int,
        *,
        final_state: dict | None = None,
        chosen_trophy_instance_id: int | None = None,
        early_forfeit_user_id: int | None = None,
    ) -> dict:
        """
        Atomically finalize a Symm Triad match (PvP or Solo Practice):
          - Transfers 1 chosen (or auto-picked best) card from Loser's 5-card match hand to Winner FOR KEEPS in PvP!
          - Repairs Loser's deck (issuing a free ★0 City Recruit if Loser dropped below 5 total cards).
          - Credits CXP rewards to both players (`category='triad'`) and updates `triad_user_stats`.
        Idempotent if `status == 'completed'`.
        """
        if not self.pool:
            return {"ok": False, "reason": "db_unavailable"}

        from triad_engine import (
            PRACTICE_DAILY_REWARD_CAP,
            PVP_DAILY_PAIR_REWARD_CAP,
            compute_practice_cxp_reward,
            compute_pvp_cxp_rewards,
            pick_best_trophy_card,
        )

        utc_date = datetime.now(timezone.utc).date()

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                m_row = await conn.fetchrow(
                    "SELECT * FROM triad_matches WHERE id = $1 FOR UPDATE",
                    match_id,
                )
                if not m_row:
                    return {"ok": False, "reason": "not_found"}
                if m_row["status"] == "completed":
                    return {"ok": True, "already_completed": True, "match": dict(m_row)}
                if m_row["status"] not in ("active", "claiming"):
                    return {"ok": False, "reason": f"invalid_status_{m_row['status']}"}

                raw_state = (
                    final_state
                    if final_state is not None
                    else (
                        json.loads(m_row["match_state"])
                        if isinstance(m_row["match_state"], str)
                        else dict(m_row["match_state"])
                    )
                )

                mode = m_row["mode"]
                challenger_id = int(m_row["challenger_id"])
                opponent_id = int(m_row["opponent_id"] or 0)

                outcome = raw_state.get("outcome") or {}
                winner_side = outcome.get("winner_side")
                final_scores = outcome.get("final_scores") or raw_state.get("scores") or {"A": 5, "B": 5}
                total_turns = int(raw_state.get("total_turns_played") or 0)

                forfeit_side: str | None = outcome.get("forfeited_by")
                if early_forfeit_user_id is not None:
                    if int(early_forfeit_user_id) == challenger_id:
                        forfeit_side = "A"
                        winner_side = "B"
                    elif int(early_forfeit_user_id) == opponent_id:
                        forfeit_side = "B"
                        winner_side = "A"
                    raw_state["outcome"] = {
                        "winner_side": winner_side,
                        "is_draw": False,
                        "forfeited_by": forfeit_side,
                        "final_scores": final_scores,
                        "round_wins": raw_state.get("round_wins") or {"A": 0, "B": 0},
                        "series_points": raw_state.get("series_points") or {"A": 0, "B": 0},
                    }

                is_draw = winner_side is None
                winner_user_id: int | None = None
                loser_user_id: int | None = None
                if winner_side == "A":
                    winner_user_id = challenger_id
                    loser_user_id = opponent_id if mode == "pvp" else None
                elif winner_side == "B":
                    winner_user_id = opponent_id if mode == "pvp" else 0
                    loser_user_id = challenger_id

                # Lock user rows in deterministic order
                real_uids = sorted({u for u in (challenger_id, opponent_id) if u > 0})
                old_balances: dict[int, int] = {}
                new_balances: dict[int, int] = {}
                for uid in real_uids:
                    urow = await conn.fetchrow(
                        "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", uid
                    )
                    old_balances[uid] = int((urow["cxp"] or 0) if urow else 0)
                    new_balances[uid] = old_balances[uid]

                stolen_instance_id: int | None = None
                stolen_card_key: str | None = None
                stolen_card_obj: dict | None = None
                story_rewards_summary: dict | None = None

                if mode == "story":
                    from triad_catalog import (
                        CARDS_BY_KEY,
                        STORY_CHAPTER_BY_NUM,
                        STORY_STAGE_BY_KEY,
                        TRIAD_STORY_CHAPTERS,
                    )

                    stage_key = m_row.get("story_stage_key") or (
                        (raw_state.get("story_meta") or {}).get("stage_key")
                    )
                    stage = STORY_STAGE_BY_KEY.get(stage_key or "")
                    forfeited_any = forfeit_side == "A"
                    o_delta = 0
                    c_delta = 0
                    story_rewards_summary = {
                        "stage_key": stage_key,
                        "first_clear": False,
                        "stage_card": None,
                        "chapter_completed": None,
                    }

                    if stage and not forfeited_any:
                        prog_row = await conn.fetchrow(
                            """
                            SELECT wins, attempts FROM triad_story_progress
                            WHERE user_id = $1 AND stage_key = $2
                            FOR UPDATE
                            """,
                            challenger_id,
                            stage["stage_key"],
                        )
                        prev_wins = int((prog_row["wins"] or 0) if prog_row else 0)

                        if winner_side == "A":
                            is_first_clear = prev_wins == 0
                            c_delta = int(
                                stage["first_clear_cxp"]
                                if is_first_clear
                                else stage["replay_cxp"]
                            )
                            await conn.execute(
                                """
                                INSERT INTO triad_story_progress (user_id, stage_key, chapter_num, stage_num, wins, attempts, first_cleared_at)
                                VALUES ($1, $2, $3, $4, 1, 1, CURRENT_TIMESTAMP)
                                ON CONFLICT (user_id, stage_key) DO UPDATE SET
                                    wins = triad_story_progress.wins + 1,
                                    first_cleared_at = COALESCE(triad_story_progress.first_cleared_at, CURRENT_TIMESTAMP),
                                    last_played_at = CURRENT_TIMESTAMP
                                """,
                                challenger_id,
                                stage["stage_key"],
                                int(stage["chapter_num"]),
                                int(stage["stage_num"]),
                            )
                            if is_first_clear:
                                story_rewards_summary["first_clear"] = True
                                if stage.get("first_clear_card"):
                                    ck, is_foil = stage["first_clear_card"]
                                    ins_sc = await conn.fetchrow(
                                        """
                                        INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
                                        VALUES ($1, $2, $3, $4)
                                        RETURNING id AS instance_id, card_key, is_foil, acquired_via, stolen_count, created_at
                                        """,
                                        challenger_id,
                                        ck,
                                        bool(is_foil),
                                        f"story_{stage['stage_key']}",
                                    )
                                    cat = CARDS_BY_KEY.get(ck) or {}
                                    sc_d = dict(ins_sc)
                                    sc_d["name"] = cat.get("name", ck)
                                    sc_d["rarity"] = int(cat.get("rarity") or 1)
                                    sc_d["glyph"] = cat.get("glyph", "🃏")
                                    story_rewards_summary["stage_card"] = sc_d

                                ch_num = int(stage["chapter_num"])
                                chapter = STORY_CHAPTER_BY_NUM.get(ch_num)
                                if chapter:
                                    ch_keys = [s["stage_key"] for s in chapter["stages"]]
                                    cleared_cnt = await conn.fetchval(
                                        """
                                        SELECT COUNT(*) FROM triad_story_progress
                                        WHERE user_id = $1 AND stage_key = ANY($2::text[]) AND wins >= 1
                                        """,
                                        challenger_id,
                                        ch_keys,
                                    )
                                    if int(cleared_cnt or 0) >= len(ch_keys):
                                        await conn.execute(
                                            """
                                            INSERT INTO triad_story_chapter_claims (user_id, chapter_num)
                                            VALUES ($1, $2)
                                            ON CONFLICT (user_id, chapter_num) DO NOTHING
                                            """,
                                            challenger_id,
                                            ch_num,
                                        )
                                        cl_row = await conn.fetchrow(
                                            """
                                            SELECT clear_bonus_claimed FROM triad_story_chapter_claims
                                            WHERE user_id = $1 AND chapter_num = $2
                                            FOR UPDATE
                                            """,
                                            challenger_id,
                                            ch_num,
                                        )
                                        if cl_row and not cl_row["clear_bonus_claimed"]:
                                            await conn.execute(
                                                """
                                                UPDATE triad_story_chapter_claims
                                                SET clear_bonus_claimed = TRUE, updated_at = CURRENT_TIMESTAMP
                                                WHERE user_id = $1 AND chapter_num = $2
                                                """,
                                                challenger_id,
                                                ch_num,
                                            )
                                            ch_cxp = int(chapter.get("clear_bonus_cxp") or 0)
                                            c_delta += ch_cxp
                                            ch_cards: list[dict] = []
                                            for b_ck, b_foil in chapter.get("clear_bonus_cards") or []:
                                                ins_bc = await conn.fetchrow(
                                                    """
                                                    INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
                                                    VALUES ($1, $2, $3, $4)
                                                    RETURNING id AS instance_id, card_key, is_foil, acquired_via, stolen_count, created_at
                                                    """,
                                                    challenger_id,
                                                    b_ck,
                                                    bool(b_foil),
                                                    f"story_ch{ch_num}_clear",
                                                )
                                                b_cat = CARDS_BY_KEY.get(b_ck) or {}
                                                bc_d = dict(ins_bc)
                                                bc_d["name"] = b_cat.get("name", b_ck)
                                                bc_d["rarity"] = int(b_cat.get("rarity") or 1)
                                                bc_d["glyph"] = b_cat.get("glyph", "🃏")
                                                ch_cards.append(bc_d)
                                            story_rewards_summary["chapter_completed"] = {
                                                "chapter_num": ch_num,
                                                "chapter_title": chapter["title"],
                                                "bonus_cxp": ch_cxp,
                                                "bonus_cards": ch_cards,
                                                "is_final_chapter": ch_num == len(TRIAD_STORY_CHAPTERS),
                                            }
                        else:
                            story_loss_cnt_today = int(
                                await conn.fetchval(
                                    """
                                    SELECT COUNT(*) FROM cxp_history
                                    WHERE user_id = $1
                                      AND category = 'triad'
                                      AND sub_type IN ('story_loss', 'story_draw')
                                      AND created_at >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
                                    """,
                                    challenger_id,
                                )
                                or 0
                            )
                            if story_loss_cnt_today < 15:
                                mult = 0.50 if is_draw else 0.25
                                c_delta = int(round(int(stage["replay_cxp"]) * mult))
                            else:
                                c_delta = 0

                    raw_state["story_rewards"] = story_rewards_summary
                    sub = (
                        "story_draw"
                        if is_draw
                        else ("story_win" if winner_side == "A" else "story_loss")
                    )
                    if c_delta > 0:
                        _, nb = await self._adjust_cxp_in_tx(
                            conn,
                            challenger_id,
                            c_delta,
                            utc_date,
                            category="triad",
                            sub_type=sub,
                            reference_id=match_id,
                            metadata={
                                "stage_key": stage_key,
                                "first_clear": story_rewards_summary["first_clear"],
                                "scores": final_scores,
                            },
                        )
                        new_balances[challenger_id] = nb

                    win_inc = 1 if winner_side == "A" else 0
                    loss_inc = 1 if winner_side == "B" else 0
                    await conn.execute(
                        """
                        UPDATE triad_user_stats
                        SET story_wins = story_wins + $2,
                            story_losses = story_losses + $3,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE user_id = $1
                        """,
                        challenger_id,
                        win_inc,
                        loss_inc,
                    )

                elif mode == "practice":
                    diff = m_row["npc_difficulty"] or "tactician"
                    practice_cnt_today = int(
                        await conn.fetchval(
                            """
                            SELECT COUNT(*) FROM cxp_history
                            WHERE user_id = $1
                              AND category = 'triad'
                              AND sub_type IN ('practice_win', 'practice_draw', 'practice_loss')
                              AND created_at >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
                            """,
                            challenger_id,
                        )
                        or 0
                    )
                    if practice_cnt_today >= PRACTICE_DAILY_REWARD_CAP:
                        c_delta = 0
                    else:
                        c_delta = compute_practice_cxp_reward(
                            winner_side,
                            "A",
                            diff,
                            forfeited_early=(forfeit_side == "A"),
                        )
                    o_delta = 0
                    sub = (
                        "practice_draw"
                        if is_draw
                        else ("practice_win" if winner_side == "A" else "practice_loss")
                    )
                    if c_delta > 0:
                        _, nb = await self._adjust_cxp_in_tx(
                            conn,
                            challenger_id,
                            c_delta,
                            utc_date,
                            category="triad",
                            sub_type=sub,
                            reference_id=match_id,
                            metadata={"difficulty": diff, "scores": final_scores},
                        )
                        new_balances[challenger_id] = nb

                    win_inc = 1 if winner_side == "A" else 0
                    loss_inc = 1 if winner_side == "B" else 0
                    draw_inc = 1 if is_draw else 0
                    await conn.execute(
                        """
                        UPDATE triad_user_stats
                        SET practice_wins = practice_wins + $2,
                            practice_losses = practice_losses + $3,
                            practice_draws = practice_draws + $4,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE user_id = $1
                        """,
                        challenger_id,
                        win_inc,
                        loss_inc,
                        draw_inc,
                    )
                else:
                    # PvP Settlement: Hefty CXP + Permanent Card Steal for Keeps!
                    r_wins = (
                        (raw_state.get("outcome") or {}).get("round_wins")
                        or raw_state.get("round_wins")
                    )
                    rewards = compute_pvp_cxp_rewards(
                        final_scores,
                        winner_side,
                        round_wins=r_wins,
                        early_forfeit_by=forfeit_side,
                        total_turns_played=total_turns,
                    )
                    pair_duels_today = int(
                        await conn.fetchval(
                            """
                            SELECT COUNT(*) FROM triad_matches
                            WHERE mode = 'pvp'
                              AND status = 'completed'
                              AND updated_at >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
                              AND (
                                  (challenger_id = $1 AND opponent_id = $2)
                                  OR (challenger_id = $2 AND opponent_id = $1)
                              )
                            """,
                            challenger_id,
                            opponent_id,
                        )
                        or 0
                    )
                    if pair_duels_today >= PVP_DAILY_PAIR_REWARD_CAP:
                        c_delta = 0
                        o_delta = 0
                    else:
                        c_delta = int(rewards["A"])
                        o_delta = int(rewards["B"])

                    # Permanent Card Steal (requires a winner and >= 5 turns played if forfeited)
                    can_steal = (
                        not is_draw
                        and winner_user_id is not None
                        and loser_user_id is not None
                        and (forfeit_side is None or total_turns >= 5)
                    )
                    if can_steal:
                        loser_side = "B" if winner_side == "A" else "A"
                        orig_loser_hand = (
                            (raw_state.get("original_hands") or {}).get(loser_side)
                            or (raw_state.get("hands") or {}).get(loser_side)
                            or []
                        )
                        if orig_loser_hand:
                            picked_card = None
                            if chosen_trophy_instance_id is not None:
                                picked_card = next(
                                    (
                                        c
                                        for c in orig_loser_hand
                                        if int(c["instance_id"]) == int(chosen_trophy_instance_id)
                                    ),
                                    None,
                                )
                            if picked_card is None:
                                picked_card = pick_best_trophy_card(orig_loser_hand)

                            cand_inst_id = int(picked_card["instance_id"])
                            owned_check = await conn.fetchrow(
                                """
                                SELECT id, card_key FROM triad_user_cards
                                WHERE id = $1 AND owner_user_id = $2
                                FOR UPDATE
                                """,
                                cand_inst_id,
                                loser_user_id,
                            )
                            if owned_check:
                                await conn.execute(
                                    """
                                    UPDATE triad_user_cards
                                    SET owner_user_id = $2,
                                        acquired_via = 'pvp_steal',
                                        stolen_from_user_id = $3,
                                        stolen_count = stolen_count + 1,
                                        updated_at = CURRENT_TIMESTAMP
                                    WHERE id = $1
                                    """,
                                    cand_inst_id,
                                    winner_user_id,
                                    loser_user_id,
                                )
                                stolen_instance_id = cand_inst_id
                                stolen_card_key = owned_check["card_key"]
                                stolen_card_obj = picked_card
                                raw_state["stolen_card"] = picked_card

                                # Ensure loser never drops below 5 playable cards & repair loser's saved 5-card deck!
                                await self._repair_user_deck_in_tx(conn, loser_user_id)

                    c_sub = (
                        "match_draw"
                        if is_draw
                        else ("match_win" if winner_side == "A" else "match_loss")
                    )
                    o_sub = (
                        "match_draw"
                        if is_draw
                        else ("match_win" if winner_side == "B" else "match_loss")
                    )

                    if c_delta != 0:
                        _, nb_c = await self._adjust_cxp_in_tx(
                            conn,
                            challenger_id,
                            c_delta,
                            utc_date,
                            category="triad",
                            sub_type=c_sub,
                            counterparty_id=opponent_id,
                            reference_id=match_id,
                            metadata={
                                "scores": final_scores,
                                "stolen_card_key": stolen_card_key,
                            },
                        )
                        new_balances[challenger_id] = nb_c

                    if o_delta != 0 and opponent_id > 0:
                        _, nb_o = await self._adjust_cxp_in_tx(
                            conn,
                            opponent_id,
                            o_delta,
                            utc_date,
                            category="triad",
                            sub_type=o_sub,
                            counterparty_id=challenger_id,
                            reference_id=match_id,
                            metadata={
                                "scores": final_scores,
                                "stolen_card_key": stolen_card_key,
                            },
                        )
                        new_balances[opponent_id] = nb_o

                    # Update stats for both PvP players
                    for uid, side_tag in ((challenger_id, "A"), (opponent_id, "B")):
                        if uid <= 0:
                            continue
                        w_inc = 1 if winner_side == side_tag else 0
                        l_inc = 1 if (not is_draw and winner_side != side_tag) else 0
                        d_inc = 1 if is_draw else 0
                        st_inc = 1 if (stolen_instance_id and winner_side == side_tag) else 0
                        lo_inc = 1 if (stolen_instance_id and winner_side != side_tag) else 0
                        await conn.execute(
                            """
                            UPDATE triad_user_stats
                            SET pvp_wins = pvp_wins + $2,
                                pvp_losses = pvp_losses + $3,
                                pvp_draws = pvp_draws + $4,
                                cards_stolen = cards_stolen + $5,
                                cards_lost = cards_lost + $6,
                                updated_at = CURRENT_TIMESTAMP
                            WHERE user_id = $1
                            """,
                            uid,
                            w_inc,
                            l_inc,
                            d_inc,
                            st_inc,
                            lo_inc,
                        )

                done_row = await conn.fetchrow(
                    """
                    UPDATE triad_matches
                    SET status = 'completed',
                        match_state = $2::jsonb,
                        winner_id = $3,
                        is_draw = $4,
                        stolen_card_instance_id = $5,
                        stolen_card_key = $6,
                        challenger_cxp_delta = $7,
                        opponent_cxp_delta = $8,
                        turn_deadline_at = NULL,
                        claim_deadline_at = NULL,
                        completed_at = CURRENT_TIMESTAMP,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = $1
                    RETURNING *
                    """,
                    match_id,
                    json.dumps(raw_state, default=str),
                    winner_user_id if (winner_user_id and winner_user_id > 0) else None,
                    is_draw,
                    stolen_instance_id,
                    stolen_card_key,
                    c_delta,
                    o_delta,
                )
                return {
                    "ok": True,
                    "already_completed": False,
                    "match": dict(done_row),
                    "stolen_card": stolen_card_obj,
                    "story_rewards": story_rewards_summary,
                    "old_balances": old_balances,
                    "new_balances": new_balances,
                }

    async def get_triad_leaderboard(self, limit: int = 20) -> list[dict]:
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT s.user_id,
                       COALESCE(u.display_name, u.username, 'User ' || s.user_id::text) AS display_name,
                       u.username,
                       COALESCE(u.cxp, 0) AS cxp,
                       s.pvp_wins, s.pvp_losses, s.pvp_draws,
                       s.practice_wins, s.story_wins, s.cards_stolen, s.cards_lost, s.packs_opened,
                       s.equipped_board_skin, s.equipped_deck_color,
                       (
                           SELECT COUNT(DISTINCT uc.card_key)
                           FROM triad_user_cards uc
                           JOIN triad_cards_catalog cc ON cc.card_key = uc.card_key
                           WHERE uc.owner_user_id = s.user_id AND cc.rarity >= 1
                       ) AS unique_cards,
                       (
                           SELECT COUNT(*)
                           FROM triad_user_cards uc
                           WHERE uc.owner_user_id = s.user_id
                       ) AS total_cards
                FROM triad_user_stats s
                LEFT JOIN users u ON u.user_id = s.user_id
                WHERE s.starter_claimed = TRUE
                ORDER BY s.pvp_wins DESC, s.story_wins DESC, s.cards_stolen DESC, unique_cards DESC, s.practice_wins DESC
                LIMIT $1
                """,
                limit,
            )
            return [dict(r) for r in rows]

    # =========================================================================
    # BUILD (RTS / CITY-BUILDER) QUERIES
    # =========================================================================

    async def get_build_leaderboard(self, limit: int = 30) -> list[dict]:
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT b.user_id,
                       COALESCE(u.display_name, u.username, 'Citizen ' || b.user_id::text) AS display_name,
                       u.username,
                       b.city_name,
                       b.prosperity_score,
                       b.district_level,
                       b.symmetry_pct,
                       b.raid_wins,
                       b.defenses_won,
                       b.total_cxp_harvested,
                       b.equipped_biome,
                       b.equipped_core,
                       jsonb_array_length(b.grid_json) AS building_count
                FROM build_cities b
                LEFT JOIN users u ON u.user_id = b.user_id
                ORDER BY b.prosperity_score DESC, b.total_cxp_harvested DESC, b.raid_wins DESC
                LIMIT $1
                """,
                limit,
            )
            return [dict(r) for r in rows]

    async def get_build_raid_logs(self, user_id: int, limit: int = 16) -> list[dict]:
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT r.*,
                       COALESCE(ua.display_name, ua.username, 'Citizen ' || r.attacker_id::text) AS attacker_name,
                       COALESCE(ud.display_name, ud.username, 'Citizen ' || r.defender_id::text) AS defender_name
                FROM build_raids r
                LEFT JOIN users ua ON ua.user_id = r.attacker_id
                LEFT JOIN users ud ON ud.user_id = r.defender_id
                WHERE r.attacker_id = $1 OR r.defender_id = $1
                ORDER BY r.created_at DESC
                LIMIT $2
                """,
                user_id,
                limit,
            )
            return [dict(r) for r in rows]

    # ------------------------------------------------------------------
    # Stripe Donations (10,000 CXP Thank-You Gift per $1 USD)
    # ------------------------------------------------------------------
    async def create_stripe_donation(
        self,
        *,
        session_id: str,
        user_id: int,
        amount_usd: int,
        cxp_reward: int,
        livemode: bool,
    ) -> None:
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO stripe_donations (session_id, user_id, amount_usd, cxp_reward, status, livemode)
                VALUES ($1, $2, $3, $4, 'pending', $5)
                ON CONFLICT (session_id) DO NOTHING
                """,
                session_id,
                user_id,
                amount_usd,
                cxp_reward,
                livemode,
            )

    async def complete_stripe_donation(
        self,
        *,
        session_id: str,
        user_id: int,
        amount_usd: int,
        cxp_reward: int,
        livemode: bool,
    ) -> dict[str, Any]:
        if not self.pool:
            raise RuntimeError("Database not initialized")
        utc_date = datetime.now(timezone.utc).date()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                row = await conn.fetchrow(
                    """
                    INSERT INTO stripe_donations (
                        session_id, user_id, amount_usd, cxp_reward, status, livemode, completed_at
                    )
                    VALUES ($1, $2, $3, $4, 'completed', $5, CURRENT_TIMESTAMP)
                    ON CONFLICT (session_id) DO UPDATE
                    SET status = 'completed',
                        completed_at = CURRENT_TIMESTAMP,
                        livemode = EXCLUDED.livemode
                    WHERE stripe_donations.status != 'completed'
                    RETURNING session_id, user_id, amount_usd, cxp_reward
                    """,
                    session_id,
                    user_id,
                    amount_usd,
                    cxp_reward,
                    livemode,
                )
                if not row:
                    existing = await conn.fetchrow(
                        "SELECT amount_usd, cxp_reward FROM stripe_donations WHERE session_id = $1",
                        session_id,
                    )
                    cur_cxp = await conn.fetchval(
                        "SELECT COALESCE(cxp, 0) FROM users WHERE user_id = $1",
                        user_id,
                    )
                    return {
                        "already_completed": True,
                        "amount_usd": int(existing["amount_usd"]) if existing else amount_usd,
                        "cxp_reward": int(existing["cxp_reward"]) if existing else cxp_reward,
                        "new_cxp": int(cur_cxp or 0),
                    }

                credited_usd = int(row["amount_usd"])
                credited_cxp = int(row["cxp_reward"])
                _, new_cxp = await self._adjust_cxp_in_tx(
                    conn,
                    user_id,
                    credited_cxp,
                    utc_date,
                    category="donation",
                    sub_type="stripe_donation",
                    metadata={
                        "session_id": session_id,
                        "amount_usd": credited_usd,
                        "livemode": livemode,
                    },
                )
                return {
                    "already_completed": False,
                    "amount_usd": credited_usd,
                    "cxp_reward": credited_cxp,
                    "new_cxp": int(new_cxp),
                }

    async def get_user_stripe_donations(
        self, user_id: int, limit: int = 15
    ) -> dict[str, Any]:
        if not self.pool:
            return {"total_usd": 0, "total_cxp": 0, "donation_count": 0, "recent": []}
        async with self.pool.acquire() as conn:
            agg = await conn.fetchrow(
                """
                SELECT COALESCE(SUM(amount_usd), 0) AS total_usd,
                       COALESCE(SUM(cxp_reward), 0) AS total_cxp,
                       COUNT(*) AS donation_count
                FROM stripe_donations
                WHERE user_id = $1 AND status = 'completed'
                """,
                user_id,
            )
            rows = await conn.fetch(
                """
                SELECT session_id, amount_usd, cxp_reward, livemode, completed_at
                FROM stripe_donations
                WHERE user_id = $1 AND status = 'completed'
                ORDER BY completed_at DESC NULLS LAST, created_at DESC
                LIMIT $2
                """,
                user_id,
                limit,
            )
            return {
                "total_usd": int(agg["total_usd"] or 0) if agg else 0,
                "total_cxp": int(agg["total_cxp"] or 0) if agg else 0,
                "donation_count": int(agg["donation_count"] or 0) if agg else 0,
                "recent": [
                    {
                        "session_id": r["session_id"],
                        "amount_usd": int(r["amount_usd"]),
                        "cxp_reward": int(r["cxp_reward"]),
                        "livemode": bool(r["livemode"]),
                        "completed_at": (
                            r["completed_at"].isoformat() if r["completed_at"] else None
                        ),
                    }
                    for r in rows
                ],
            }

    # ------------------------------------------------------------------
    # Memory Curator, Anti-Spam Purge & Holistic Dossier Synthesis Helpers
    # ------------------------------------------------------------------
    async def get_memory_curation_state(self) -> dict[str, Any]:
        if not self.pool:
            return {"v1_done": False, "last_curation_at": None}
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT COALESCE(memory_curator_v1_done, FALSE) AS v1_done,
                       last_memory_curation_at
                FROM bot_config
                WHERE id = 1
                """
            )
            if not row:
                return {"v1_done": False, "last_curation_at": None}
            return {
                "v1_done": bool(row["v1_done"]),
                "last_curation_at": row["last_memory_curation_at"],
            }

    async def mark_memory_curation_completed(self, *, mark_v1_done: bool = True) -> None:
        if not self.pool:
            return
        async with self.pool.acquire() as conn:
            if mark_v1_done:
                await conn.execute(
                    """
                    UPDATE bot_config
                    SET memory_curator_v1_done = TRUE,
                        last_memory_curation_at = CURRENT_TIMESTAMP
                    WHERE id = 1
                    """
                )
            else:
                await conn.execute(
                    """
                    UPDATE bot_config
                    SET last_memory_curation_at = CURRENT_TIMESTAMP
                    WHERE id = 1
                    """
                )
            self._config_cache = None

    async def purge_automated_miniapp_memories(self) -> dict[str, int]:
        """
        Remove automated symm.city Mini App game-telemetry / broadcast spam memories
        (slot jackpots, piggy vaults, multi-spins, routine achievement unlocks, heist
        shields/traps, bot practice/story clears, clicker taps) while strictly preserving
        `PROJECT_KNOWLEDGE`, `DIRECTIVE`, and genuine human conversations/projects.
        """
        if not self.pool:
            return {"deleted_docs": 0, "marked_dirty_profiles": 0}

        telemetry_regex = (
            r"(\[mini app event\]"
            r"|symm slots"
            r"|777 jackpot"
            r"|piggy vault"
            r"|hype chest"
            r"|multi-spin"
            r"|slot machine (jackpot|win|streak|payout)"
            r"|jackpot(s)? in (the )?slot"
            r"|achievement(s)? unlocked"
            r"|unlocked (the )?.{1,50} achievement"
            r"|aegis shield"
            r"|dampener field"
            r"|reversal trap"
            r"|targeted heist"
            r"|uno-reversed"
            r"|symm triad story"
            r"|triad story chapter"
            r"|bot practice"
            r"|cxp clicker"
            r"|curio gift shop"
            r"|drone raid)"
        )

        async with self.pool.acquire() as conn:
            async with conn.transaction():
                deleted_rows = await conn.fetch(
                    """
                    DELETE FROM memory_documents
                    WHERE category NOT IN ('PROJECT_KNOWLEDGE', 'DIRECTIVE')
                      AND (
                          title ~* $1
                          OR summary ~* $1
                          OR content ~* $1
                      )
                    RETURNING id, subject_user_id
                    """,
                    telemetry_regex,
                )
                # Also mark all remaining mini_app_activity_log rows as digested so legacy queues stay quiet
                await conn.execute(
                    "UPDATE mini_app_activity_log SET memory_digested = TRUE WHERE memory_digested = FALSE"
                )
                affected_uids = sorted(
                    {
                        int(r["subject_user_id"])
                        for r in deleted_rows
                        if r["subject_user_id"] and int(r["subject_user_id"]) > 0
                    }
                )
                dirty_cnt = 0
                if affected_uids:
                    dirty_res = await conn.execute(
                        "UPDATE user_memory_profiles SET dossier_dirty = TRUE WHERE user_id = ANY($1::bigint[])",
                        affected_uids,
                    )
                    dirty_cnt = (
                        int(dirty_res.split()[-1])
                        if isinstance(dirty_res, str) and dirty_res.split()[-1].isdigit()
                        else 0
                    )
                return {
                    "deleted_docs": len(deleted_rows),
                    "marked_dirty_profiles": dirty_cnt,
                }

    async def delete_memory_documents_by_ids(self, doc_ids: list[int]) -> int:
        if not self.pool or not doc_ids:
            return 0
        clean_ids = sorted({int(x) for x in doc_ids if int(x) > 0})
        if not clean_ids:
            return 0
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                DELETE FROM memory_documents
                WHERE id = ANY($1::bigint[])
                  AND category != 'DIRECTIVE'
                RETURNING id, subject_user_id
                """,
                clean_ids,
            )
            affected_uids = sorted(
                {int(r["subject_user_id"]) for r in rows if r["subject_user_id"] and int(r["subject_user_id"]) > 0}
            )
            if affected_uids:
                await conn.execute(
                    "UPDATE user_memory_profiles SET dossier_dirty = TRUE WHERE user_id = ANY($1::bigint[])",
                    affected_uids,
                )
            return len(rows)

    async def find_semantic_duplicate_pairs(
        self,
        *,
        similarity_threshold: float = 0.865,
        limit: int = 45,
    ) -> list[dict[str, Any]]:
        """
        Use `pgvector` cosine similarity to detect pairs of semantically redundant memories
        belonging to the same subject (`COALESCE(subject_user_id, 0)`).
        """
        if not self.pool or not self.has_pgvector:
            return []
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT a.id AS id_a,
                       b.id AS id_b,
                       COALESCE(a.subject_user_id, 0) AS subject_key,
                       a.scope AS scope_a,
                       a.subject_user_id AS subject_user_id,
                       COALESCE(a.subject_name, b.subject_name) AS subject_name,
                       a.category AS cat_a,
                       b.category AS cat_b,
                       a.title AS title_a,
                       b.title AS title_b,
                       a.summary AS summary_a,
                       b.summary AS summary_b,
                       a.content AS content_a,
                       b.content AS content_b,
                       a.importance_score AS imp_a,
                       b.importance_score AS imp_b,
                       COALESCE(a.reinforcement_count, 1) AS reinf_a,
                       COALESCE(b.reinforcement_count, 1) AS reinf_b,
                       (1.0 - (a.embedding <=> b.embedding)) AS similarity
                FROM memory_documents a
                JOIN memory_documents b
                  ON a.id < b.id
                 AND COALESCE(a.subject_user_id, 0) = COALESCE(b.subject_user_id, 0)
                WHERE a.embedding IS NOT NULL
                  AND b.embedding IS NOT NULL
                  AND (1.0 - (a.embedding <=> b.embedding)) >= $1
                ORDER BY similarity DESC
                LIMIT $2
                """,
                float(similarity_threshold),
                int(limit),
            )
            return [dict(r) for r in rows]

    async def apply_memory_decay_and_reweighting(self) -> int:
        """
        Normalize inflated one-off scores and gently decay unreinforced transient tangents
        while rewarding multi-session reinforced memories (`reinforcement_count >= 2`).
        """
        if not self.pool:
            return 0
        async with self.pool.acquire() as conn:
            # 1. Clamp unreinforced single-mention non-directive/non-project memories that got over-scored (> 7.6)
            r1 = await conn.execute(
                """
                UPDATE memory_documents
                SET importance_score = LEAST(importance_score, 7.2)
                WHERE COALESCE(reinforcement_count, 1) <= 1
                  AND category NOT IN ('DIRECTIVE', 'PROJECT_KNOWLEDGE', 'USER_FACT')
                  AND importance_score > 7.2
                """
            )
            # 2. Gently decay unreinforced older (> 21 days) event/banter tangents toward 5.6
            r2 = await conn.execute(
                """
                UPDATE memory_documents
                SET importance_score = GREATEST(4.8, importance_score - 0.35)
                WHERE COALESCE(reinforcement_count, 1) <= 1
                  AND category IN ('EVENT_PAST', 'COMMUNICATION_STYLE')
                  AND COALESCE(last_reinforced_at, created_at) < (CURRENT_TIMESTAMP - INTERVAL '21 days')
                  AND importance_score > 5.6
                """
            )
            c1 = int(r1.split()[-1]) if isinstance(r1, str) and r1.split()[-1].isdigit() else 0
            c2 = int(r2.split()[-1]) if isinstance(r2, str) and r2.split()[-1].isdigit() else 0
            return c1 + c2

    async def get_dirty_dossier_user_ids(
        self,
        *,
        limit: int = 30,
        force_all: bool = False,
    ) -> list[int]:
        if not self.pool:
            return []
        async with self.pool.acquire() as conn:
            if force_all:
                rows = await conn.fetch(
                    """
                    SELECT DISTINCT uid FROM (
                        SELECT user_id AS uid FROM user_memory_profiles WHERE user_id > 0
                        UNION
                        SELECT subject_user_id AS uid FROM memory_documents WHERE subject_user_id > 0
                    ) q
                    ORDER BY uid ASC
                    LIMIT $1
                    """,
                    int(limit),
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT p.user_id AS uid
                    FROM user_memory_profiles p
                    WHERE p.user_id > 0
                      AND (COALESCE(p.dossier_dirty, TRUE) = TRUE OR p.dossier_compiled_at IS NULL)
                    UNION
                    SELECT DISTINCT m.subject_user_id AS uid
                    FROM memory_documents m
                    LEFT JOIN user_memory_profiles p2 ON p2.user_id = m.subject_user_id
                    WHERE m.subject_user_id > 0 AND p2.user_id IS NULL
                    LIMIT $1
                    """,
                    int(limit),
                )
            return [int(r["uid"]) for r in rows if r["uid"] and int(r["uid"]) > 0]

    async def get_stratified_memories_for_user_dossier(
        self,
        user_id: int,
        *,
        include_owner_projects: bool = False,
    ) -> dict[str, Any]:
        """
        Retrieve a balanced, full-history inventory of a citizen's memories across ALL time
        periods (earliest roots -> middle -> recent) and ALL categories so dossier synthesis
        reflects their complete identity rather than the last hour of chat.
        """
        if not self.pool:
            return {"user": None, "existing_profile": None, "memories": [], "projects": []}
        async with self.pool.acquire() as conn:
            u_row = await conn.fetchrow("SELECT * FROM users WHERE user_id = $1", user_id)
            p_row = await conn.fetchrow(
                "SELECT * FROM user_memory_profiles WHERE user_id = $1", user_id
            )
            m_rows = await conn.fetch(
                """
                SELECT id, category, title, summary, content, importance_score,
                       COALESCE(reinforcement_count, 1) AS reinforcement_count,
                       created_at, updated_at
                FROM memory_documents
                WHERE subject_user_id = $1
                ORDER BY id ASC
                """,
                user_id,
            )
            proj_rows = []
            if include_owner_projects:
                proj_rows = await conn.fetch(
                    """
                    SELECT id, category, title, summary, content, importance_score,
                           COALESCE(reinforcement_count, 1) AS reinforcement_count
                    FROM memory_documents
                    WHERE category = 'PROJECT_KNOWLEDGE'
                    ORDER BY (importance_score + LEAST(2.0, (COALESCE(reinforcement_count, 1) - 1) * 0.5)) DESC,
                             id ASC
                    LIMIT 28
                    """
                )
            return {
                "user": dict(u_row) if u_row else None,
                "existing_profile": dict(p_row) if p_row else None,
                "memories": [dict(r) for r in m_rows],
                "projects": [dict(r) for r in proj_rows],
            }

    async def save_holistic_user_dossier(
        self,
        user_id: int,
        *,
        canonical_name: str,
        username: str | None,
        known_aliases: list[str] | None,
        bio_summary: str,
        personality_and_style: str,
        interests: list[str],
        notable_facts: list[str],
    ) -> None:
        """
        Save a freshly compiled holistic Citizen Dossier, REPLACING stale/arcade-polluted
        `bio_summary`, `personality_and_style`, `interests`, and `notable_facts` cleanly.
        """
        if not self.pool or user_id <= 0:
            return
        async with self.pool.acquire() as conn:
            existing = await conn.fetchrow(
                "SELECT * FROM user_memory_profiles WHERE user_id = $1", user_id
            )
            msg_stats = await conn.fetchrow(
                """
                SELECT COUNT(*) AS cnt, MIN(created_at) AS first_ts, MAX(created_at) AS last_ts
                FROM group_chat_messages
                WHERE user_id = $1 AND COALESCE(is_bot, FALSE) = FALSE
                """,
                user_id,
            )
            mcnt = int(msg_stats["cnt"] or 0) if msg_stats else 0
            f_ts = msg_stats["first_ts"] if msg_stats else None
            l_ts = msg_stats["last_ts"] if msg_stats else None

            old_aliases: list[str] = []
            if existing and existing["known_aliases"]:
                raw_al = existing["known_aliases"]
                old_aliases = (
                    json.loads(raw_al)
                    if isinstance(raw_al, str)
                    else list(raw_al)
                )
            merged_aliases: list[str] = []
            seen_al: set[str] = set()
            for item in [*old_aliases, *(known_aliases or [])]:
                s = str(item).strip()
                if s and s.lower() not in seen_al:
                    seen_al.add(s.lower())
                    merged_aliases.append(s)

            clean_interests = [str(x).strip() for x in (interests or []) if str(x).strip()][:18]
            clean_facts = [str(x).strip() for x in (notable_facts or []) if str(x).strip()][:18]
            clean_cname = (
                canonical_name
                or (existing["canonical_name"] if existing else None)
                or f"User {user_id}"
            )[:255]
            clean_uname = (
                (username or "").lstrip("@")
                or (existing["username"] if existing else None)
                or None
            )
            if clean_uname:
                clean_uname = clean_uname[:255]

            await conn.execute(
                """
                INSERT INTO user_memory_profiles (
                    user_id, canonical_name, username, known_aliases,
                    bio_summary, personality_and_style, interests, notable_facts,
                    message_count, first_seen_at, last_seen_at,
                    dossier_compiled_at, dossier_dirty, updated_at
                )
                VALUES (
                    $1, $2, $3, $4::jsonb,
                    $5, $6, $7::jsonb, $8::jsonb,
                    $9, $10, $11,
                    CURRENT_TIMESTAMP, FALSE, CURRENT_TIMESTAMP
                )
                ON CONFLICT (user_id) DO UPDATE
                SET canonical_name = EXCLUDED.canonical_name,
                    username = COALESCE(EXCLUDED.username, user_memory_profiles.username),
                    known_aliases = EXCLUDED.known_aliases,
                    bio_summary = EXCLUDED.bio_summary,
                    personality_and_style = EXCLUDED.personality_and_style,
                    interests = EXCLUDED.interests,
                    notable_facts = EXCLUDED.notable_facts,
                    message_count = GREATEST(COALESCE(user_memory_profiles.message_count, 0), EXCLUDED.message_count),
                    first_seen_at = COALESCE(LEAST(user_memory_profiles.first_seen_at, EXCLUDED.first_seen_at), user_memory_profiles.first_seen_at, EXCLUDED.first_seen_at),
                    last_seen_at = COALESCE(GREATEST(user_memory_profiles.last_seen_at, EXCLUDED.last_seen_at), user_memory_profiles.last_seen_at, EXCLUDED.last_seen_at),
                    dossier_compiled_at = CURRENT_TIMESTAMP,
                    dossier_dirty = FALSE,
                    updated_at = CURRENT_TIMESTAMP
                """,
                user_id,
                clean_cname,
                clean_uname,
                json.dumps(merged_aliases[:15], ensure_ascii=False),
                (bio_summary or "").strip(),
                (personality_and_style or "").strip(),
                json.dumps(clean_interests, ensure_ascii=False),
                json.dumps(clean_facts, ensure_ascii=False),
                mcnt,
                f_ts,
                l_ts,
            )


db = Database()
