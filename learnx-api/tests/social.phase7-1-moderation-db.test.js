import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertTestDatabaseName,
  buildTestPostgresPoolConfig,
  closePgPool,
  getPgPool,
} from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { clearPgUsers, createPgUser } from './helpers/pgIdentityTestHelper.js';

describe('Social Phase 7.1: Moderation Database Migration (0010) & Integrity', () => {
  async function seedPostAndComments({ author, subjectName = null }) {
    const pool = getPgPool();
    let subjectId = null;

    if (subjectName) {
      const subRes = await pool.query(
        'INSERT INTO subjects (name, description) VALUES ($1, $2) RETURNING id',
        [subjectName, 'Moderation DB test subject']
      );
      subjectId = subRes.rows[0].id;
    }

    const postRes = await pool.query(
      `
        INSERT INTO discussion_posts (author_id, scope, subject_id, title, body)
        VALUES ($1::uuid, $2::discussion_scope, $3::uuid, $4, $5)
        RETURNING id
      `,
      [
        author.pgId,
        subjectId ? 'SUBJECT' : 'GENERAL',
        subjectId,
        'Original Post Title',
        'Original Post Body',
      ]
    );
    const postId = postRes.rows[0].id;

    const parentRes = await pool.query(
      `
        INSERT INTO discussion_comments (post_id, author_id, body)
        VALUES ($1::uuid, $2::uuid, 'Original parent comment text')
        RETURNING id
      `,
      [postId, author.pgId]
    );
    const parentCommentId = parentRes.rows[0].id;

    const reply1Res = await pool.query(
      `
        INSERT INTO discussion_comments (post_id, parent_comment_id, author_id, body)
        VALUES ($1::uuid, $2::uuid, $3::uuid, 'Original reply 1 text')
        RETURNING id
      `,
      [postId, parentCommentId, author.pgId]
    );

    const reply2Res = await pool.query(
      `
        INSERT INTO discussion_comments (post_id, parent_comment_id, author_id, body)
        VALUES ($1::uuid, $2::uuid, $3::uuid, 'Original reply 2 text')
        RETURNING id
      `,
      [postId, parentCommentId, author.pgId]
    );

    return {
      subjectId,
      postId,
      parentCommentId,
      reply1Id: reply1Res.rows[0].id,
      reply2Id: reply2Res.rows[0].id,
    };
  }

  beforeEach(async () => {
    assertTestDatabaseName(buildTestPostgresPoolConfig().database);
    await clearPgUsers();
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('1. Schema Objects, Enums, Indexes & Functions Verification', () => {
    it('creates all expected moderation tables, columns, enums, triggers, indexes, and helper functions without purge schema', async () => {
      const pool = getPgPool();

      const tablesRes = await pool.query(
        `
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name IN ('content_reports', 'moderation_audit_logs')
          ORDER BY table_name
        `
      );
      expect(tablesRes.rows.map((r) => r.table_name)).toEqual([
        'content_reports',
        'moderation_audit_logs',
      ]);

      // Decision D: no purge_counts column in moderation_audit_logs
      const purgeColRes = await pool.query(
        `
          SELECT column_name
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'moderation_audit_logs'
            AND column_name = 'purge_counts'
        `
      );
      expect(purgeColRes.rows).toHaveLength(0);

      const enumRes = await pool.query(
        `
          SELECT t.typname AS enum_name, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels
          FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          WHERE t.typname IN (
            'content_moderation_status',
            'report_target_type',
            'audit_target_type',
            'report_reason',
            'report_status',
            'moderation_action'
          )
          GROUP BY t.typname
          ORDER BY t.typname
        `
      );
      const enums = Object.fromEntries(enumRes.rows.map((r) => [r.enum_name, r.labels]));
      expect(enums).toEqual({
        audit_target_type: ['POST', 'COMMENT'],
        content_moderation_status: ['ACTIVE', 'HIDDEN', 'REMOVED'],
        moderation_action: [
          'HIDE_CONTENT',
          'RESTORE_CONTENT',
          'REMOVE_CONTENT',
          'MARK_UNDER_REVIEW',
          'DISMISS_REPORT',
        ],
        report_reason: [
          'SPAM',
          'HARASSMENT',
          'HATE_SPEECH',
          'MISINFORMATION',
          'OFF_TOPIC',
          'INAPPROPRIATE_CONTENT',
          'OTHER',
        ],
        report_status: ['PENDING', 'UNDER_REVIEW', 'RESOLVED_ACTION_TAKEN', 'DISMISSED'],
        report_target_type: ['POST', 'COMMENT'],
      });

      const triggersRes = await pool.query(
        `
          SELECT trigger_name
          FROM information_schema.triggers
          WHERE trigger_schema = 'public'
            AND trigger_name IN (
              'trg_posts_prevent_removed_reactivation',
              'trg_comments_prevent_removed_reactivation',
              'trg_comments_cascade_parent_removal',
              'trg_content_reports_set_updated_at',
              'trg_moderation_audit_logs_immutable',
              'trg_moderation_audit_logs_no_truncate'
            )
          ORDER BY trigger_name
        `
      );
      expect(triggersRes.rows).toHaveLength(6);

      const indexesRes = await pool.query(
        `
          SELECT indexname, indexdef
          FROM pg_indexes
          WHERE schemaname = 'public'
            AND indexname IN (
              'uq_users_single_social_moderator',
              'uq_reports_open_post_reporter',
              'uq_reports_open_comment_reporter',
              'idx_posts_general_feed',
              'idx_posts_subject_feed',
              'idx_posts_author_feed',
              'idx_comments_active_author'
            )
          ORDER BY indexname
        `
      );
      expect(indexesRes.rows).toHaveLength(7);
      const defs = Object.fromEntries(indexesRes.rows.map((r) => [r.indexname, r.indexdef]));
      expect(defs.idx_posts_general_feed).toContain("moderation_status = 'ACTIVE'");
      expect(defs.idx_posts_subject_feed).toContain("moderation_status = 'ACTIVE'");
      expect(defs.idx_posts_author_feed).toContain("moderation_status = 'ACTIVE'");
      expect(defs.idx_comments_active_author).toContain("moderation_status = 'ACTIVE'");

      const fnRes = await pool.query(
        `
          SELECT proname
          FROM pg_proc
          WHERE pronamespace = 'public'::regnamespace
            AND proname = 'soft_delete_discussion_comment_thread'
        `
      );
      expect(fnRes.rows).toHaveLength(1);
    });
  });

  describe('2. Single Designated Social Moderator Enforcement (Decision A)', () => {
    it('defaults can_moderate_social to FALSE, blocks STUDENT assignment, allows one ADMIN at a time, and supports handoff after disabling', async () => {
      const pool = getPgPool();
      const student = await createPgUser({ username: 'm_student', role: ROLES.STUDENT });
      const admin1 = await createPgUser({ username: 'm_admin1', role: ROLES.ADMIN });
      const admin2 = await createPgUser({ username: 'm_admin2', role: ROLES.ADMIN });

      // Default is FALSE for both ADMIN and STUDENT
      const defaultsRes = await pool.query(
        'SELECT id, role, can_moderate_social FROM users WHERE id = ANY($1::uuid[])',
        [[student.pgId, admin1.pgId, admin2.pgId]]
      );
      for (const row of defaultsRes.rows) {
        expect(row.can_moderate_social).toBe(false);
      }

      // STUDENT cannot be assigned moderation capability via UPDATE or INSERT
      await expect(
        pool.query('UPDATE users SET can_moderate_social = TRUE WHERE id = $1::uuid', [
          student.pgId,
        ])
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_users_moderator_must_be_admin',
      });

      await expect(
        pool.query(
          `
            INSERT INTO users (username, password_hash, role, can_moderate_social)
            VALUES ('m_student_mod', 'hash', 'STUDENT', TRUE)
          `
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_users_moderator_must_be_admin',
      });

      // ADMIN 1 can receive moderation capability
      await pool.query('UPDATE users SET can_moderate_social = TRUE WHERE id = $1::uuid', [
        admin1.pgId,
      ]);

      // Designated moderator cannot be demoted to STUDENT while enabled
      await expect(
        pool.query("UPDATE users SET role = 'STUDENT' WHERE id = $1::uuid", [admin1.pgId])
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_users_moderator_must_be_admin',
      });

      // Second ADMIN cannot receive capability while ADMIN 1 holds it
      await expect(
        pool.query('UPDATE users SET can_moderate_social = TRUE WHERE id = $1::uuid', [
          admin2.pgId,
        ])
      ).rejects.toMatchObject({
        code: '23505',
        constraint: 'uq_users_single_social_moderator',
      });

      // Disabling ADMIN 1 permits ADMIN 2 to become the designated moderator
      await pool.query('UPDATE users SET can_moderate_social = FALSE WHERE id = $1::uuid', [
        admin1.pgId,
      ]);
      const handoff = await pool.query(
        'UPDATE users SET can_moderate_social = TRUE WHERE id = $1::uuid RETURNING can_moderate_social',
        [admin2.pgId]
      );
      expect(handoff.rows[0].can_moderate_social).toBe(true);
    });
  });

  describe('3. Moderation States, Mandatory Reasons & Terminal Removal', () => {
    it('enforces valid moderation states, mandatory non-blank reasons, and prevents reactivation from REMOVED', async () => {
      const pool = getPgPool();
      const author = await createPgUser({ username: 'mod_state_author', role: ROLES.STUDENT });
      const mod = await createPgUser({ username: 'mod_state_admin', role: ROLES.ADMIN });
      await pool.query('UPDATE users SET can_moderate_social = TRUE WHERE id = $1::uuid', [mod.pgId]);

      const { postId, reply1Id } = await seedPostAndComments({ author });

      // Invalid enum status rejected
      await expect(
        pool.query("UPDATE discussion_posts SET moderation_status = 'DELETED' WHERE id = $1::uuid", [
          postId,
        ])
      ).rejects.toMatchObject({ code: '22P02' });

      // Mandatory reason & moderated_at enforced for HIDDEN and REMOVED
      await expect(
        pool.query(
          `
            UPDATE discussion_posts
            SET moderation_status = 'HIDDEN', moderated_at = NOW(), moderation_reason = '   '
            WHERE id = $1::uuid
          `,
          [postId]
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_posts_moderation_consistency',
      });

      await expect(
        pool.query(
          `
            UPDATE discussion_posts
            SET moderation_status = 'REMOVED', moderated_at = NULL, moderation_reason = 'Spam'
            WHERE id = $1::uuid
          `,
          [postId]
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_posts_moderation_consistency',
      });

      // ACTIVE -> HIDDEN -> ACTIVE succeeds when consistency constraint holds
      await pool.query(
        `
          UPDATE discussion_posts
          SET moderation_status = 'HIDDEN',
              moderated_by = $2::uuid,
              moderated_at = NOW(),
              moderation_reason = 'Temporarily hidden for verification'
          WHERE id = $1::uuid
        `,
        [postId, mod.pgId]
      );

      // ACTIVE cannot retain non-null moderated_at
      await expect(
        pool.query(
          "UPDATE discussion_posts SET moderation_status = 'ACTIVE' WHERE id = $1::uuid",
          [postId]
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_posts_moderation_consistency',
      });

      await pool.query(
        `
          UPDATE discussion_posts
          SET moderation_status = 'ACTIVE',
              moderated_by = NULL,
              moderated_at = NULL,
              moderation_reason = ''
          WHERE id = $1::uuid
        `,
        [postId]
      );

      // HIDDEN/ACTIVE -> REMOVED is terminal on both posts and comments
      await pool.query(
        `
          UPDATE discussion_posts
          SET moderation_status = 'REMOVED',
              moderated_by = $2::uuid,
              moderated_at = NOW(),
              moderation_reason = 'Severe policy violation'
          WHERE id = $1::uuid
        `,
        [postId, mod.pgId]
      );

      await expect(
        pool.query(
          `
            UPDATE discussion_posts
            SET moderation_status = 'ACTIVE', moderated_by = NULL, moderated_at = NULL, moderation_reason = ''
            WHERE id = $1::uuid
          `,
          [postId]
        )
      ).rejects.toMatchObject({ code: '23514' });

      await expect(
        pool.query(
          `
            UPDATE discussion_posts
            SET moderation_status = 'HIDDEN', moderation_reason = 'Downgrade attempt'
            WHERE id = $1::uuid
          `,
          [postId]
        )
      ).rejects.toMatchObject({ code: '23514' });

      // Same check & terminal removal guarantee on individual reply comment
      await expect(
        pool.query(
          `
            UPDATE discussion_comments
            SET moderation_status = 'HIDDEN', moderated_at = NOW(), moderation_reason = ''
            WHERE id = $1::uuid
          `,
          [reply1Id]
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_comments_moderation_consistency',
      });

      await pool.query(
        `
          UPDATE discussion_comments
          SET moderation_status = 'REMOVED',
              moderated_by = $2::uuid,
              moderated_at = NOW(),
              moderation_reason = 'Abusive reply'
          WHERE id = $1::uuid
        `,
        [reply1Id, mod.pgId]
      );

      await expect(
        pool.query(
          `
            UPDATE discussion_comments
            SET moderation_status = 'ACTIVE', moderated_by = NULL, moderated_at = NULL, moderation_reason = ''
            WHERE id = $1::uuid
          `,
          [reply1Id]
        )
      ).rejects.toMatchObject({ code: '23514' });
    });
  });

  describe('4. Content Reports Integrity, Duplicate Prevention & No Auto-Resolution (Decision B)', () => {
    it('validates reasons/statuses/XOR targets, blocks duplicate open reports, allows post-resolution reports, and never auto-resolves', async () => {
      const pool = getPgPool();
      const author = await createPgUser({ username: 'rep_author', role: ROLES.STUDENT });
      const reporter1 = await createPgUser({ username: 'rep_stu1', role: ROLES.STUDENT });
      const reporter2 = await createPgUser({ username: 'rep_stu2', role: ROLES.STUDENT });
      const mod = await createPgUser({ username: 'rep_mod', role: ROLES.ADMIN });
      await pool.query('UPDATE users SET can_moderate_social = TRUE WHERE id = $1::uuid', [mod.pgId]);

      const { postId, parentCommentId, reply1Id } = await seedPostAndComments({ author });

      // Invalid enums and target XOR rejections
      await expect(
        pool.query(
          `
            INSERT INTO content_reports (target_type, post_id, reporter_id, reason)
            VALUES ('POST', $1::uuid, $2::uuid, 'INVALID_REASON')
          `,
          [postId, reporter1.pgId]
        )
      ).rejects.toMatchObject({ code: '22P02' });

      await expect(
        pool.query(
          `
            INSERT INTO content_reports (target_type, post_id, reporter_id, reason, status)
            VALUES ('POST', $1::uuid, $2::uuid, 'SPAM', 'AUTO_CLOSED')
          `,
          [postId, reporter1.pgId]
        )
      ).rejects.toMatchObject({ code: '22P02' });

      await expect(
        pool.query(
          `
            INSERT INTO content_reports (target_type, post_id, comment_id, reporter_id, reason)
            VALUES ('POST', $1::uuid, $2::uuid, $3::uuid, 'SPAM')
          `,
          [postId, parentCommentId, reporter1.pgId]
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_reports_target_xor',
      });

      // Valid POST report + duplicate open report (PENDING and UNDER_REVIEW) rejected
      const repPost1 = (
        await pool.query(
          `
            INSERT INTO content_reports (target_type, post_id, reporter_id, reason, details)
            VALUES ('POST', $1::uuid, $2::uuid, 'HARASSMENT', 'Targeted insult')
            RETURNING id, status, updated_at
          `,
          [postId, reporter1.pgId]
        )
      ).rows[0];
      expect(repPost1.status).toBe('PENDING');

      await expect(
        pool.query(
          `
            INSERT INTO content_reports (target_type, post_id, reporter_id, reason)
            VALUES ('POST', $1::uuid, $2::uuid, 'SPAM')
          `,
          [postId, reporter1.pgId]
        )
      ).rejects.toMatchObject({
        code: '23505',
        constraint: 'uq_reports_open_post_reporter',
      });

      // Different reporter can open report on same post simultaneously
      const repPostOther = await pool.query(
        `
          INSERT INTO content_reports (target_type, post_id, reporter_id, reason)
          VALUES ('POST', $1::uuid, $2::uuid, 'SPAM')
          RETURNING id
        `,
        [postId, reporter2.pgId]
      );
      expect(repPostOther.rows).toHaveLength(1);

      // Valid COMMENT (reply) report + duplicate open comment report rejected
      const repReply = (
        await pool.query(
          `
            INSERT INTO content_reports (target_type, comment_id, reporter_id, reason)
            VALUES ('COMMENT', $1::uuid, $2::uuid, 'OFF_TOPIC')
            RETURNING id
          `,
          [reply1Id, reporter1.pgId]
        )
      ).rows[0];

      await expect(
        pool.query(
          `
            INSERT INTO content_reports (target_type, comment_id, reporter_id, reason)
            VALUES ('COMMENT', $1::uuid, $2::uuid, 'SPAM')
          `,
          [reply1Id, reporter1.pgId]
        )
      ).rejects.toMatchObject({
        code: '23505',
        constraint: 'uq_reports_open_comment_reporter',
      });

      // UNDER_REVIEW remains open -> duplicate still blocked
      await pool.query(
        `
          UPDATE content_reports
          SET status = 'UNDER_REVIEW', reviewed_by = $2::uuid
          WHERE id = $1::uuid
        `,
        [repPost1.id, mod.pgId]
      );

      await expect(
        pool.query(
          `
            INSERT INTO content_reports (target_type, post_id, reporter_id, reason)
            VALUES ('POST', $1::uuid, $2::uuid, 'MISINFORMATION')
          `,
          [postId, reporter1.pgId]
        )
      ).rejects.toMatchObject({
        code: '23505',
        constraint: 'uq_reports_open_post_reporter',
      });

      // Decision B: hiding target post or removing reply does NOT auto-resolve open reports
      await pool.query(
        `
          UPDATE discussion_posts
          SET moderation_status = 'HIDDEN', moderated_by = $2::uuid, moderated_at = NOW(), moderation_reason = 'Hidden directly'
          WHERE id = $1::uuid
        `,
        [postId, mod.pgId]
      );
      await pool.query(
        `
          UPDATE discussion_comments
          SET moderation_status = 'REMOVED', moderated_by = $2::uuid, moderated_at = NOW(), moderation_reason = 'Removed directly'
          WHERE id = $1::uuid
        `,
        [reply1Id, mod.pgId]
      );

      const postReportAfterMod = await pool.query(
        'SELECT status, reviewed_at FROM content_reports WHERE id = $1::uuid',
        [repPost1.id]
      );
      expect(postReportAfterMod.rows[0]).toEqual({ status: 'UNDER_REVIEW', reviewed_at: null });

      const commentReportAfterMod = await pool.query(
        'SELECT status, reviewed_at FROM content_reports WHERE id = $1::uuid',
        [repReply.id]
      );
      expect(commentReportAfterMod.rows[0]).toEqual({ status: 'PENDING', reviewed_at: null });

      // Closing a report requires reviewed_at and non-blank resolution_note
      await expect(
        pool.query(
          `
            UPDATE content_reports
            SET status = 'DISMISSED', reviewed_at = NOW(), resolution_note = '   '
            WHERE id = $1::uuid
          `,
          [repPost1.id]
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_reports_resolution_consistency',
      });

      // Explicit resolution to DISMISSED permits a fresh report by the same reporter
      await pool.query(
        `
          UPDATE content_reports
          SET status = 'DISMISSED', reviewed_by = $2::uuid, reviewed_at = NOW(), resolution_note = 'Insufficient evidence'
          WHERE id = $1::uuid
        `,
        [repPost1.id, mod.pgId]
      );

      const repPostReopened = (
        await pool.query(
          `
            INSERT INTO content_reports (target_type, post_id, reporter_id, reason)
            VALUES ('POST', $1::uuid, $2::uuid, 'INAPPROPRIATE_CONTENT')
            RETURNING id, status
          `,
          [postId, reporter1.pgId]
        )
      ).rows[0];
      expect(repPostReopened.status).toBe('PENDING');

      // Explicit resolution to RESOLVED_ACTION_TAKEN also permits a later report
      await pool.query(
        `
          UPDATE content_reports
          SET status = 'RESOLVED_ACTION_TAKEN', reviewed_by = $2::uuid, reviewed_at = NOW(), resolution_note = 'Action taken explicitly'
          WHERE id = $1::uuid
        `,
        [repReply.id, mod.pgId]
      );
      const repCommentAgain = await pool.query(
        `
          INSERT INTO content_reports (target_type, comment_id, reporter_id, reason)
          VALUES ('COMMENT', $1::uuid, $2::uuid, 'SPAM')
          RETURNING id, status
        `,
        [reply1Id, reporter1.pgId]
      );
      expect(repCommentAgain.rows[0].status).toBe('PENDING');

      // Reporter deletion retains report row via ON DELETE SET NULL on reporter_id
      await pool.query('DELETE FROM users WHERE id = $1::uuid', [reporter2.pgId]);
      const preservedOther = await pool.query(
        'SELECT id, reporter_id, status FROM content_reports WHERE id = $1::uuid',
        [repPostOther.rows[0].id]
      );
      expect(preservedOther.rows[0]).toEqual({
        id: repPostOther.rows[0].id,
        reporter_id: null,
        status: 'PENDING',
      });
    });
  });

  describe('5. Comment Soft-Deletion & Moderator Removal Reply Cascade (Decision C)', () => {
    it('cascades parent soft-deletion to replies cleanly without placeholders while preserving records and depth constraints', async () => {
      const pool = getPgPool();
      const author = await createPgUser({ username: 'cd_author', role: ROLES.STUDENT });
      const { postId, parentCommentId, reply1Id, reply2Id } = await seedPostAndComments({ author });

      // Pre-mark reply2 as already soft-deleted by author earlier to ensure earlier metadata stays untouched
      const earlierDelTime = '2026-01-15T10:00:00.000Z';
      await pool.query(
        `
          UPDATE discussion_comments
          SET deleted_at = $2::timestamptz, deleted_by = $3::uuid
          WHERE id = $1::uuid
        `,
        [reply2Id, earlierDelTime, author.pgId]
      );

      // Soft-deleting a single reply via soft_delete_discussion_comment_thread would not touch parent
      // Here we test parent soft-deletion cascading to active child reply1
      const res = await pool.query(
        'SELECT * FROM soft_delete_discussion_comment_thread($1::uuid, $2::uuid) ORDER BY id',
        [parentCommentId, author.pgId]
      );
      expect(res.rows.map((r) => r.id).sort()).toEqual([parentCommentId, reply1Id].sort());

      const rowsRes = await pool.query(
        `
          SELECT id, body, deleted_at, deleted_by, moderation_status
          FROM discussion_comments
          WHERE post_id = $1::uuid
          ORDER BY created_at ASC, id ASC
        `,
        [postId]
      );
      expect(rowsRes.rows).toHaveLength(3);
      const byId = Object.fromEntries(rowsRes.rows.map((r) => [r.id, r]));

      // No placeholder strings stored in body; original bodies & ACTIVE moderation_status preserved
      expect(byId[parentCommentId].body).toBe('Original parent comment text');
      expect(byId[parentCommentId].deleted_at).not.toBeNull();
      expect(byId[parentCommentId].deleted_by).toBe(author.pgId);
      expect(byId[parentCommentId].moderation_status).toBe('ACTIVE');

      expect(byId[reply1Id].body).toBe('Original reply 1 text');
      expect(byId[reply1Id].deleted_at.toISOString()).toBe(
        byId[parentCommentId].deleted_at.toISOString()
      );
      expect(byId[reply1Id].deleted_by).toBe(author.pgId);
      expect(byId[reply1Id].moderation_status).toBe('ACTIVE');

      // Already-deleted reply2 keeps its earlier deletion timestamp
      expect(byId[reply2Id].deleted_at.toISOString()).toBe(earlierDelTime);

      // Existing 1-level reply constraint remains enforced on remaining/new comments
      await expect(
        pool.query(
          `
            INSERT INTO discussion_comments (post_id, parent_comment_id, author_id, body)
            VALUES ($1::uuid, $2::uuid, $3::uuid, 'Deeply nested attempt')
          `,
          [postId, reply1Id, author.pgId]
        )
      ).rejects.toMatchObject({ code: '23514' });
    });

    it('cascades moderator parent comment REMOVED to child replies via DB trigger while preserving deleted_at distinction and original bodies', async () => {
      const pool = getPgPool();
      const author = await createPgUser({ username: 'cr_author', role: ROLES.STUDENT });
      const mod = await createPgUser({ username: 'cr_mod', role: ROLES.ADMIN });
      await pool.query('UPDATE users SET can_moderate_social = TRUE WHERE id = $1::uuid', [mod.pgId]);

      const { postId, parentCommentId, reply1Id, reply2Id } = await seedPostAndComments({ author });

      // Pre-mark reply2 as already individually REMOVED with an earlier reason
      await pool.query(
        `
          UPDATE discussion_comments
          SET moderation_status = 'REMOVED',
              moderated_by = $2::uuid,
              moderated_at = '2026-02-01T12:00:00.000Z'::timestamptz,
              moderation_reason = 'Prior individual reply removal'
          WHERE id = $1::uuid
        `,
        [reply2Id, mod.pgId]
      );

      // Moderator removes parent comment
      await pool.query(
        `
          UPDATE discussion_comments
          SET moderation_status = 'REMOVED',
              moderated_by = $2::uuid,
              moderated_at = NOW(),
              moderation_reason = 'Harassment in parent comment'
          WHERE id = $1::uuid
        `,
        [parentCommentId, mod.pgId]
      );

      const rowsRes = await pool.query(
        `
          SELECT id, body, deleted_at, deleted_by, moderation_status, moderated_by, moderation_reason
          FROM discussion_comments
          WHERE post_id = $1::uuid
        `,
        [postId]
      );
      const byId = Object.fromEntries(rowsRes.rows.map((r) => [r.id, r]));

      // Parent & active reply1 both marked REMOVED, no [deleted]/[removed] placeholders, deleted_at stays NULL
      expect(byId[parentCommentId]).toMatchObject({
        body: 'Original parent comment text',
        deleted_at: null,
        deleted_by: null,
        moderation_status: 'REMOVED',
        moderated_by: mod.pgId,
        moderation_reason: 'Harassment in parent comment',
      });
      expect(byId[reply1Id]).toMatchObject({
        body: 'Original reply 1 text',
        deleted_at: null,
        deleted_by: null,
        moderation_status: 'REMOVED',
        moderated_by: mod.pgId,
        moderation_reason: 'Harassment in parent comment',
      });

      // Previously REMOVED reply2 retains its original moderation_reason
      expect(byId[reply2Id].moderation_reason).toBe('Prior individual reply removal');

      // Neither parent nor cascaded reply can be reactivated out of REMOVED
      await expect(
        pool.query(
          `
            UPDATE discussion_comments
            SET moderation_status = 'ACTIVE', moderated_by = NULL, moderated_at = NULL, moderation_reason = ''
            WHERE id = $1::uuid
          `,
          [reply1Id]
        )
      ).rejects.toMatchObject({ code: '23514' });
    });
  });

  describe('6. Audit Log Immutability, Snapshot Retention & Privilege Boundaries', () => {
    it('enforces append-only triggers, preserves snapshots independently of user deletion, and verifies least-privilege role enforcement', async () => {
      const pool = getPgPool();
      const author = await createPgUser({ username: 'aud_author', role: ROLES.STUDENT });
      const mod = await createPgUser({ username: 'aud_mod', role: ROLES.ADMIN });
      await pool.query('UPDATE users SET can_moderate_social = TRUE WHERE id = $1::uuid', [mod.pgId]);

      const { postId, parentCommentId } = await seedPostAndComments({
        author,
        subjectName: 'Audit Subject',
      });

      // Committed audit row using zero foreign keys
      const insertedAudit = (
        await pool.query(
          `
            INSERT INTO moderation_audit_logs (
              moderator_external_id,
              moderator_username_snapshot,
              action,
              target_type,
              post_external_id,
              comment_external_id,
              target_external_id,
              target_author_external_id,
              target_author_username_snapshot,
              target_body_snapshot,
              reason,
              previous_state,
              new_state
            ) VALUES (
              $1::uuid,
              'aud_mod',
              'REMOVE_CONTENT',
              'COMMENT',
              $2::uuid,
              $3::uuid,
              $3::uuid,
              $4::uuid,
              'aud_author',
              'Original parent comment text',
              'Verified abuse',
              'ACTIVE',
              'REMOVED'
            )
            RETURNING id
          `,
          [mod.pgId, postId, parentCommentId, author.pgId]
        )
      ).rows[0];

      // Constraint rejects mismatched target references or empty state strings
      await expect(
        pool.query(
          `
            INSERT INTO moderation_audit_logs (
              action, target_type, post_external_id, comment_external_id, target_external_id, previous_state, new_state
            ) VALUES (
              'HIDE_CONTENT', 'POST', $1::uuid, $2::uuid, $1::uuid, 'ACTIVE', 'HIDDEN'
            )
          `,
          [postId, parentCommentId]
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_mod_audit_target_references',
      });

      // Trigger rejects UPDATE, DELETE, and TRUNCATE even for runtime role
      await expect(
        pool.query("UPDATE moderation_audit_logs SET reason = 'Tampered' WHERE id = $1::uuid", [
          insertedAudit.id,
        ])
      ).rejects.toMatchObject({ code: '42501' });

      await expect(
        pool.query('DELETE FROM moderation_audit_logs WHERE id = $1::uuid', [insertedAudit.id])
      ).rejects.toMatchObject({ code: '42501' });

      await expect(pool.query('TRUNCATE TABLE moderation_audit_logs')).rejects.toMatchObject({
        code: '42501',
      });

      // Deleting referenced users (author + mod) preserves audit row intact without touching immutable table
      await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [
        [author.pgId, mod.pgId],
      ]);
      const survived = await pool.query(
        `
          SELECT moderator_username_snapshot, target_author_username_snapshot, target_body_snapshot, reason
          FROM moderation_audit_logs
          WHERE id = $1::uuid
        `,
        [insertedAudit.id]
      );
      expect(survived.rows[0]).toEqual({
        moderator_username_snapshot: 'aud_mod',
        target_author_username_snapshot: 'aud_author',
        target_body_snapshot: 'Original parent comment text',
        reason: 'Verified abuse',
      });

      // Verify actual runtime PG role & PUBLIC privilege boundaries honestly
      const roleInfo = (
        await pool.query(
          `
            SELECT
              current_user AS runtime_user,
              r.rolsuper AS is_superuser,
              has_table_privilege('public', 'moderation_audit_logs', 'UPDATE') AS public_update,
              has_table_privilege('public', 'moderation_audit_logs', 'DELETE') AS public_delete,
              has_table_privilege('public', 'moderation_audit_logs', 'TRUNCATE') AS public_truncate
            FROM pg_roles r
            WHERE r.rolname = current_user
          `
        )
      ).rows[0];
      expect(roleInfo.public_update).toBe(false);
      expect(roleInfo.public_delete).toBe(false);
      expect(roleInfo.public_truncate).toBe(false);

      // Verify a non-superuser application role (SELECT + INSERT only) is blocked by PostgreSQL privileges + ownership
      // before even reaching triggers, and cannot disable triggers via ALTER TABLE
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('CREATE ROLE learnx_audit_least_priv NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE');
        await client.query('GRANT USAGE ON SCHEMA public TO learnx_audit_least_priv');
        await client.query('GRANT SELECT, INSERT ON moderation_audit_logs TO learnx_audit_least_priv');
        await client.query('SET LOCAL ROLE learnx_audit_least_priv');

        // Permitted INSERT
        const roleInsert = await client.query(
          `
            INSERT INTO moderation_audit_logs (
              action, target_type, post_external_id, target_external_id, target_body_snapshot, previous_state, new_state
            ) VALUES (
              'HIDE_CONTENT', 'POST', $1::uuid, $1::uuid, 'Role test post', 'ACTIVE', 'HIDDEN'
            ) RETURNING id
          `,
          [postId]
        );
        expect(roleInsert.rows[0].id).toBeTruthy();

        // Denied UPDATE / DELETE / TRUNCATE / ALTER TRIGGER at PostgreSQL privilege layer (42501)
        for (const sql of [
          `UPDATE moderation_audit_logs SET reason = 'x' WHERE id = '${insertedAudit.id}'`,
          `DELETE FROM moderation_audit_logs WHERE id = '${insertedAudit.id}'`,
          'TRUNCATE TABLE moderation_audit_logs',
          'ALTER TABLE moderation_audit_logs DISABLE TRIGGER trg_moderation_audit_logs_immutable',
        ]) {
          await client.query('SAVEPOINT sp_priv_check');
          await expect(client.query(sql)).rejects.toMatchObject({ code: '42501' });
          await client.query('ROLLBACK TO SAVEPOINT sp_priv_check');
        }

        await client.query('ROLLBACK');
      } finally {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
      }

      // Deleting the discussion post (cascading child comments & reports) preserves audit snapshots intact
      await pool.query('DELETE FROM discussion_posts WHERE id = $1::uuid', [postId]);
      const postAuditSurvived = await pool.query(
        `
          SELECT id, post_external_id, comment_external_id, target_body_snapshot
          FROM moderation_audit_logs
          WHERE id = $1::uuid
        `,
        [insertedAudit.id]
      );
      expect(postAuditSurvived.rows[0]).toEqual({
        id: insertedAudit.id,
        post_external_id: postId,
        comment_external_id: parentCommentId,
        target_body_snapshot: 'Original parent comment text',
      });
    });
  });
});
