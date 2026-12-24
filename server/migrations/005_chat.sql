-- Only messages that passed moderation are saved.
create table chat_messages (
  id         bigint generated always as identity primary key,
  match_id   text not null references matches (id) on delete cascade,
  user_id    bigint not null references users (id) on delete cascade,
  text       text not null check (char_length(text) between 1 and 300),
  created_at timestamptz not null default now()
);

-- For "the last 50 messages of this match".
create index chat_messages_match_idx on chat_messages (match_id, id desc);
create index chat_messages_user_idx on chat_messages (user_id);
