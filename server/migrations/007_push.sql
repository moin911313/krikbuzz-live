-- The keys that prove to Google and Apple that a notification is from us. The
-- first server that starts makes them. They must never change, or every phone
-- would have to subscribe again. "id" allows only one row.
create table push_keys (
  id          boolean primary key default true check (id),
  public_key  text not null,
  private_key text not null
);

-- Phones that want to hear about wickets, only for one game.
create table push_subscriptions (
  endpoint   text primary key,  -- the private address of this phone
  match_id   text not null references matches (id) on delete cascade,
  game_no    integer not null,
  p256dh     text not null,     -- these two let only this phone read the message
  auth       text not null,
  created_at timestamptz not null default now()
);

create index push_subscriptions_game_idx on push_subscriptions (match_id, game_no);
