-- Sound and video that MeTube fetches from a link (ADR 0032).

-- One row: what the administrator has turned on, and what has been seen of MeTube.
CREATE TABLE metube (
    enabled    boolean NOT NULL,
    keeps_files boolean NOT NULL
);
INSERT INTO metube (enabled, keeps_files) VALUES (false, false);

-- A row stays until MeTube's copy is gone, also after its account.
CREATE TABLE link_fetch (
    id         uuid        PRIMARY KEY,
    account_id uuid        REFERENCES account (id) ON DELETE SET NULL,
    video      text        NOT NULL,
    kind       text        NOT NULL,
    clip_from  double precision,
    clip_to    double precision,
    state      text        NOT NULL,
    percent    integer,
    title      text,
    seconds    integer,
    file       text,
    code       text,
    max        integer,
    quality    text        NOT NULL,
    in_metube  boolean     NOT NULL,
    readded    boolean     NOT NULL,
    added_at   timestamptz,
    retry_at   timestamptz,
    created_at timestamptz NOT NULL,
    ended_at   timestamptz,
    removed    boolean     NOT NULL
);
CREATE INDEX link_fetch_account ON link_fetch (account_id, created_at);
