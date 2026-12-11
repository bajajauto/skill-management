-- Skills platform schema for MySQL 8 (InnoDB, utf8mb4).
-- Safe to run repeatedly: every table is CREATE TABLE IF NOT EXISTS. The server applies this file at start-up.
-- Timestamps are DATETIME(3) in UTC. Each table's `extra` column keeps any field the app adds that has no column yet.

-- ===================== Frameworks (cohorts) =====================
-- A cohort is one organization + business unit. It keeps a working draft and an append-only list of published versions.

CREATE TABLE IF NOT EXISTS cohorts (
  id          VARCHAR(100) NOT NULL,
  created_at  DATETIME(3)  NOT NULL,
  updated_at  DATETIME(3)  NOT NULL,
  closed_at   DATETIME(3)  NULL COMMENT 'Set when a TD admin marks a live cohort completed',
  extra       JSON         NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

-- version 0 is the working draft; 1, 2, ... are the published versions, which never change once published
-- (apart from the four deadlines, which are operational dates).
CREATE TABLE IF NOT EXISTS cohort_versions (
  cohort_id                 VARCHAR(100)  NOT NULL,
  version                   INT UNSIGNED  NOT NULL,
  published_at              DATETIME(3)   NULL,
  organization              VARCHAR(10)   NOT NULL DEFAULT '',
  business_unit             VARCHAR(120)  NOT NULL DEFAULT '',
  structure                 VARCHAR(40)   NOT NULL,
  rated_at                  VARCHAR(20)   NOT NULL,
  label_skill               VARCHAR(60)   NOT NULL,
  label_subskill            VARCHAR(60)   NOT NULL,
  label_task                VARCHAR(60)   NOT NULL,
  self_assessment_deadline  DATE          NULL,
  test_deadline             DATE          NULL,
  evaluation_deadline       DATE          NULL,
  calibration_deadline      DATE          NULL,
  levels                    JSON          NOT NULL COMMENT 'Proficiency levels: [{id, name}]',
  scale                     JSON          NULL,
  evidence                  JSON          NULL,
  scoring                   JSON          NULL COMMENT 'Score bands, weights and the bar for clearing a skill',
  score_names               JSON          NULL,
  self_names                JSON          NULL,
  reviewed                  JSON          NULL,
  extra                     JSON          NULL,
  PRIMARY KEY (cohort_id, version),
  KEY ix_cohort_versions_unit (organization, business_unit),
  CONSTRAINT fk_cohort_versions_cohort FOREIGN KEY (cohort_id) REFERENCES cohorts (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS framework_nodes (
  cohort_id    VARCHAR(100)  NOT NULL,
  version      INT UNSIGNED  NOT NULL,
  id           VARCHAR(120)  NOT NULL,
  sort_order   INT UNSIGNED  NOT NULL,
  type         ENUM('skill', 'subskill', 'task') NOT NULL,
  parent_id    VARCHAR(120)  NULL,
  level_id     VARCHAR(100)  NULL,
  name         VARCHAR(500)  NOT NULL,
  description  TEXT          NULL,
  job_profile  VARCHAR(160)  NULL COMMENT 'Set when a skill applies to one job profile only',
  source_name  VARCHAR(500)  NULL,
  critical     TINYINT(1)    NOT NULL DEFAULT 0,
  extra        JSON          NULL,
  PRIMARY KEY (cohort_id, version, id),
  KEY ix_nodes_order (cohort_id, version, sort_order),
  CONSTRAINT fk_nodes_version FOREIGN KEY (cohort_id, version) REFERENCES cohort_versions (cohort_id, version) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS questions (
  cohort_id    VARCHAR(100)  NOT NULL,
  version      INT UNSIGNED  NOT NULL,
  id           VARCHAR(120)  NOT NULL,
  sort_order   INT UNSIGNED  NOT NULL,
  skill_id     VARCHAR(120)  NULL,
  level_id     VARCHAR(100)  NULL,
  text         TEXT          NOT NULL,
  option_a     TEXT          NULL,
  option_b     TEXT          NULL,
  option_c     TEXT          NULL,
  option_d     TEXT          NULL,
  correct      VARCHAR(1)    NOT NULL DEFAULT '',
  explanation  TEXT          NULL,
  difficulty   VARCHAR(10)   NOT NULL DEFAULT 'medium',
  topic        VARCHAR(255)  NULL,
  active       TINYINT(1)    NOT NULL DEFAULT 1,
  extra        JSON          NULL,
  PRIMARY KEY (cohort_id, version, id),
  KEY ix_questions_skill (cohort_id, version, skill_id, level_id),
  CONSTRAINT fk_questions_version FOREIGN KEY (cohort_id, version) REFERENCES cohort_versions (cohort_id, version) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ===================== Employee assessment =====================

CREATE TABLE IF NOT EXISTS employee_assessments (
  employee_id           VARCHAR(40)  NOT NULL,
  current_level_id      VARCHAR(100) NULL,
  self_scale            TINYINT      NULL COMMENT '4 once ratings are on the 1-4 scale',
  self_submitted_at     DATETIME(3)  NULL,
  reflection_proud      TEXT         NULL,
  reflection_focus      TEXT         NULL,
  reflection_support    TEXT         NULL,
  reflection_saved_at   DATETIME(3)  NULL,
  extra                 JSON         NULL,
  PRIMARY KEY (employee_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS self_ratings (
  employee_id  VARCHAR(40)  NOT NULL,
  skill_id     VARCHAR(120) NOT NULL,
  rating       TINYINT      NOT NULL,
  comment      TEXT         NULL,
  extra        JSON         NULL,
  PRIMARY KEY (employee_id, skill_id),
  CONSTRAINT fk_self_ratings_employee FOREIGN KEY (employee_id) REFERENCES employee_assessments (employee_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- One objective test (all skills together) per person per level and cycle. The id is only unique for that person.
CREATE TABLE IF NOT EXISTS test_attempts (
  id              VARCHAR(64)  NOT NULL,
  employee_id     VARCHAR(40)  NOT NULL,
  seq             INT UNSIGNED NOT NULL,
  level_id        VARCHAR(100) NULL,
  cycle_id        VARCHAR(60)  NULL,
  cohort_id       VARCHAR(100) NULL COMMENT 'The framework version the test was taken against (no key: the cohort may be deleted later)',
  version         INT UNSIGNED NULL,
  skill_id        VARCHAR(120) NULL COMMENT 'Only for older tests taken one skill at a time',
  status          VARCHAR(20)  NOT NULL,
  started_at      DATETIME(3)  NULL,
  submitted_at    DATETIME(3)  NULL,
  pct             DOUBLE       NULL,
  score           TINYINT      NULL,
  correct         INT          NULL,
  earned          DOUBLE       NULL,
  possible        DOUBLE       NULL,
  timed_out       TINYINT(1)   NOT NULL DEFAULT 0,
  auto_submitted  TINYINT(1)   NOT NULL DEFAULT 0,
  extra           JSON         NULL,
  PRIMARY KEY (employee_id, id),
  KEY ix_attempts_employee (employee_id, seq),
  CONSTRAINT fk_attempts_employee FOREIGN KEY (employee_id) REFERENCES employee_assessments (employee_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS test_attempt_questions (
  employee_id  VARCHAR(40)  NOT NULL,
  attempt_id   VARCHAR(64)  NOT NULL,
  position     INT UNSIGNED NOT NULL,
  question_id  VARCHAR(120) NOT NULL,
  chosen       VARCHAR(1)   NULL,
  PRIMARY KEY (employee_id, attempt_id, position),
  CONSTRAINT fk_attempt_questions FOREIGN KEY (employee_id, attempt_id) REFERENCES test_attempts (employee_id, id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS test_attempt_skills (
  employee_id VARCHAR(40)  NOT NULL,
  attempt_id  VARCHAR(64)  NOT NULL,
  skill_id    VARCHAR(120) NOT NULL,
  pct         DOUBLE       NULL,
  score       TINYINT      NULL,
  correct     INT          NULL,
  total       INT          NULL,
  earned      DOUBLE       NULL,
  possible    DOUBLE       NULL,
  PRIMARY KEY (employee_id, attempt_id, skill_id),
  CONSTRAINT fk_attempt_skills FOREIGN KEY (employee_id, attempt_id) REFERENCES test_attempts (employee_id, id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Each time the person left the test (tab switch, leaving full screen, screenshot or print keys).
CREATE TABLE IF NOT EXISTS test_attempt_violations (
  employee_id VARCHAR(40)  NOT NULL,
  attempt_id  VARCHAR(64)  NOT NULL,
  seq         INT UNSIGNED NOT NULL,
  type        VARCHAR(30)  NOT NULL,
  at          DATETIME(3)  NOT NULL,
  PRIMARY KEY (employee_id, attempt_id, seq),
  CONSTRAINT fk_attempt_violations FOREIGN KEY (employee_id, attempt_id) REFERENCES test_attempts (employee_id, id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ===================== Manager evaluation and skip-level calibration =====================

-- One row per employee and skill: the manager's evaluation, a draft until submitted.
CREATE TABLE IF NOT EXISTS evaluations (
  employee_id  VARCHAR(40)  NOT NULL,
  skill_id     VARCHAR(120) NOT NULL,
  status       VARCHAR(20)  NOT NULL,
  comment      TEXT         NULL,
  evaluated_at DATETIME(3)  NULL,
  evaluated_by VARCHAR(40)  NULL,
  extra        JSON         NULL,
  PRIMARY KEY (employee_id, skill_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS evaluation_answers (
  employee_id  VARCHAR(40)  NOT NULL,
  skill_id     VARCHAR(120) NOT NULL,
  task_id      VARCHAR(120) NOT NULL,
  answer       ENUM('yes', 'no', 'na') NOT NULL,
  PRIMARY KEY (employee_id, skill_id, task_id),
  CONSTRAINT fk_eval_answers FOREIGN KEY (employee_id, skill_id) REFERENCES evaluations (employee_id, skill_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- The skip-level manager's own review of a skill. `based_on` fingerprints the manager answers it was made against.
CREATE TABLE IF NOT EXISTS calibrations (
  employee_id  VARCHAR(40)  NOT NULL,
  skill_id     VARCHAR(120) NOT NULL,
  reason       TEXT         NULL,
  by_user      VARCHAR(40)  NULL,
  by_name      VARCHAR(160) NULL,
  calibrated_at DATETIME(3) NULL,
  based_on     TEXT         NULL,
  extra        JSON         NULL,
  PRIMARY KEY (employee_id, skill_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS calibration_answers (
  employee_id  VARCHAR(40)  NOT NULL,
  skill_id     VARCHAR(120) NOT NULL,
  task_id      VARCHAR(120) NOT NULL,
  answer       ENUM('yes', 'no', 'na') NULL,
  task_reason  TEXT         NULL,
  PRIMARY KEY (employee_id, skill_id, task_id),
  CONSTRAINT fk_cal_answers FOREIGN KEY (employee_id, skill_id) REFERENCES calibrations (employee_id, skill_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ===================== BU HR and manager actions =====================

-- Who was reminded and when. `target` is an employee id, or "mgr:<manager name>" for a reminder to a manager.
CREATE TABLE IF NOT EXISTS reminders (
  owner_id     VARCHAR(40)  NOT NULL COMMENT 'The manager or BU HR who sent it',
  target       VARCHAR(190) NOT NULL,
  reminded_at  DATETIME(3)  NOT NULL,
  PRIMARY KEY (owner_id, target)
) ENGINE=InnoDB;

-- A skip-level manager a BU HR filled in for someone who had none, or a choice to let them through without one.
CREATE TABLE IF NOT EXISTS skip_manager_mappings (
  employee_id   VARCHAR(40)  NOT NULL,
  skip_manager  VARCHAR(160) NULL,
  mapped_by     VARCHAR(40)  NULL,
  mapped_at     DATETIME(3)  NULL,
  waived_at     DATETIME(3)  NULL,
  waived_by     VARCHAR(40)  NULL,
  PRIMARY KEY (employee_id)
) ENGINE=InnoDB;

-- One-time seeding markers and similar flags.
CREATE TABLE IF NOT EXISTS app_meta (
  name        VARCHAR(100) NOT NULL,
  value       JSON         NULL,
  updated_at  DATETIME(3)  NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB;

-- Workbooks uploaded from Data uploads, kept as they arrived (sheet by sheet) until each kind is mapped to its destination.
CREATE TABLE IF NOT EXISTS upload_batches (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind          VARCHAR(40)  NOT NULL,
  file_name     VARCHAR(255) NOT NULL,
  uploaded_by   VARCHAR(40)  NOT NULL,
  uploaded_at   DATETIME(3)  NOT NULL,
  sheet_count   INT UNSIGNED NOT NULL,
  record_count  INT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY ix_upload_batches_kind (kind, uploaded_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS upload_sheets (
  batch_id      BIGINT UNSIGNED NOT NULL,
  sheet_order   INT UNSIGNED NOT NULL,
  name          VARCHAR(120) NOT NULL,
  headers       JSON         NOT NULL,
  data_rows     LONGTEXT     NOT NULL,
  record_count  INT UNSIGNED NOT NULL,
  PRIMARY KEY (batch_id, sheet_order),
  CONSTRAINT fk_upload_sheets_batch FOREIGN KEY (batch_id) REFERENCES upload_batches (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- A name given to a saved upload; without one it shows as its version number.
CREATE TABLE IF NOT EXISTS upload_labels (
  batch_id  BIGINT UNSIGNED NOT NULL,
  label     VARCHAR(120)    NOT NULL,
  PRIMARY KEY (batch_id),
  CONSTRAINT fk_upload_labels_batch FOREIGN KEY (batch_id) REFERENCES upload_batches (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS upload_favourites (
  batch_id  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (batch_id),
  CONSTRAINT fk_upload_favourites_batch FOREIGN KEY (batch_id) REFERENCES upload_batches (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- A deleted version. Its contents are gone, but its upload_batches row stays so later versions keep their numbers.
CREATE TABLE IF NOT EXISTS upload_removed (
  batch_id    BIGINT UNSIGNED NOT NULL,
  removed_at  DATETIME(3)     NOT NULL,
  PRIMARY KEY (batch_id),
  CONSTRAINT fk_upload_removed_batch FOREIGN KEY (batch_id) REFERENCES upload_batches (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- What each person's self assessment, reflection, evaluation and calibration held when a cycle ended.
CREATE TABLE IF NOT EXISTS cycle_archive (
  cycle_id     VARCHAR(60) NOT NULL,
  employee_id  VARCHAR(40) NOT NULL,
  data         JSON        NOT NULL,
  PRIMARY KEY (cycle_id, employee_id)
) ENGINE=InnoDB;

-- ===================== Organisation: teams, job profiles, skill clusters, employees =====================
-- A team covers one or more business units across one or more locations.
CREATE TABLE IF NOT EXISTS org_business_units (
  id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name  VARCHAR(120) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_org_business_units (name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS org_locations (
  id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name  VARCHAR(120) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_org_locations (name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS org_teams (
  id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

-- Every business unit + location pair a team covers. A pair belongs to one team at most, so a person's team can be worked out from theirs.
CREATE TABLE IF NOT EXISTS org_team_coverage (
  business_unit_id  INT UNSIGNED NOT NULL,
  location_id       INT UNSIGNED NOT NULL,
  team_id           INT UNSIGNED NOT NULL,
  PRIMARY KEY (business_unit_id, location_id),
  KEY ix_org_coverage_team (team_id),
  CONSTRAINT fk_org_coverage_unit FOREIGN KEY (business_unit_id) REFERENCES org_business_units (id),
  CONSTRAINT fk_org_coverage_location FOREIGN KEY (location_id) REFERENCES org_locations (id),
  CONSTRAINT fk_org_coverage_team FOREIGN KEY (team_id) REFERENCES org_teams (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS org_job_profiles (
  id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name  VARCHAR(160) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_org_job_profiles (name)
) ENGINE=InnoDB;

-- The job profiles a team can have: the picklist for its employees.
CREATE TABLE IF NOT EXISTS org_team_job_profiles (
  team_id         INT UNSIGNED NOT NULL,
  job_profile_id  INT UNSIGNED NOT NULL,
  PRIMARY KEY (team_id, job_profile_id),
  CONSTRAINT fk_org_tjp_team FOREIGN KEY (team_id) REFERENCES org_teams (id) ON DELETE CASCADE,
  CONSTRAINT fk_org_tjp_profile FOREIGN KEY (job_profile_id) REFERENCES org_job_profiles (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS org_skill_clusters (
  id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name  VARCHAR(190) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_org_skill_clusters (name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS org_job_profile_clusters (
  job_profile_id  INT UNSIGNED NOT NULL,
  cluster_id      INT UNSIGNED NOT NULL,
  PRIMARY KEY (job_profile_id, cluster_id),
  CONSTRAINT fk_org_jpc_profile FOREIGN KEY (job_profile_id) REFERENCES org_job_profiles (id) ON DELETE CASCADE,
  CONSTRAINT fk_org_jpc_cluster FOREIGN KEY (cluster_id) REFERENCES org_skill_clusters (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Which saved upload the employee directory was last replaced from, so it can be marked as the current one.
CREATE TABLE IF NOT EXISTS org_directory_source (
  id          TINYINT UNSIGNED NOT NULL,
  batch_id    BIGINT UNSIGNED NULL,
  applied_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

-- The employee table. Whether a job profile is assigned, and who the skip manager is, are worked out when read.
CREATE TABLE IF NOT EXISTS org_employees (
  ticket_id          VARCHAR(40)  NOT NULL,
  name               VARCHAR(160) NOT NULL,
  level              VARCHAR(60)  NOT NULL DEFAULT '',
  business_unit_id   INT UNSIGNED NULL,
  location_id        INT UNSIGNED NULL,
  team_id            INT UNSIGNED NULL COMMENT 'The team covering the business unit + location, kept in step automatically',
  job_profile_id     INT UNSIGNED NULL,
  manager_ticket_id  VARCHAR(40)  NULL,
  email              VARCHAR(190) NOT NULL DEFAULT '',
  department         VARCHAR(160) NOT NULL DEFAULT '',
  hire_date          VARCHAR(20)  NOT NULL DEFAULT '',
  company            VARCHAR(160) NOT NULL DEFAULT '',
  sector             VARCHAR(160) NOT NULL DEFAULT '',
  function_name      VARCHAR(200) NOT NULL DEFAULT '',
  manager_name       VARCHAR(160) NOT NULL DEFAULT '',
  manager_email      VARCHAR(190) NOT NULL DEFAULT '',
  buhr_ticket_id     VARCHAR(40) NOT NULL DEFAULT '',
  buhr_name          VARCHAR(160) NOT NULL DEFAULT '',
  buhr_email         VARCHAR(190) NOT NULL DEFAULT '',
  bu_head_ticket_id  VARCHAR(40) NOT NULL DEFAULT '',
  bu_head_name       VARCHAR(160) NOT NULL DEFAULT '',
  bu_head_email      VARCHAR(190) NOT NULL DEFAULT '',
  updated_at         DATETIME(3)  NOT NULL,
  PRIMARY KEY (ticket_id),
  KEY ix_org_employees_team (team_id),
  KEY ix_org_employees_manager (manager_ticket_id),
  CONSTRAINT fk_org_employees_unit FOREIGN KEY (business_unit_id) REFERENCES org_business_units (id),
  CONSTRAINT fk_org_employees_location FOREIGN KEY (location_id) REFERENCES org_locations (id),
  CONSTRAINT fk_org_employees_team FOREIGN KEY (team_id) REFERENCES org_teams (id) ON DELETE SET NULL,
  CONSTRAINT fk_org_employees_profile FOREIGN KEY (job_profile_id) REFERENCES org_job_profiles (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Where each person stands in each skill cluster. A row is never removed when they move on: it goes inactive and keeps its level.
CREATE TABLE IF NOT EXISTS org_employee_clusters (
  ticket_id          VARCHAR(40)      NOT NULL,
  cluster_id         INT UNSIGNED     NOT NULL,
  proficiency        TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '1 Basic, 2 Intermediate, 3 Advanced',
  active             TINYINT(1)       NOT NULL DEFAULT 1,
  first_assigned_at  DATETIME(3)      NOT NULL,
  updated_at         DATETIME(3)      NOT NULL,
  PRIMARY KEY (ticket_id, cluster_id),
  CONSTRAINT fk_org_ec_employee FOREIGN KEY (ticket_id) REFERENCES org_employees (ticket_id) ON DELETE CASCADE,
  CONSTRAINT fk_org_ec_cluster FOREIGN KEY (cluster_id) REFERENCES org_skill_clusters (id)
) ENGINE=InnoDB;

-- The learning history shown on a skill card: moves between teams and job profiles, and what happened to each cluster.
CREATE TABLE IF NOT EXISTS org_employee_history (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_id  VARCHAR(40)  NOT NULL,
  at         DATETIME(3)  NOT NULL,
  event      VARCHAR(40)  NOT NULL,
  detail     JSON         NOT NULL,
  PRIMARY KEY (id),
  KEY ix_org_history_employee (ticket_id, id),
  CONSTRAINT fk_org_history_employee FOREIGN KEY (ticket_id) REFERENCES org_employees (ticket_id) ON DELETE CASCADE
) ENGINE=InnoDB;
