-- The words that the rules below look up. A test keeps the nicknames the same
-- as src/core/nicknames.ts.
insert into rowmate.nickname_words (part, word)
select 1, unnest(array[
    'Quiet', 'Brave', 'Early', 'Gentle', 'Bright', 'Steady', 'Curious', 'Sunny', 'Patient',
    'Swift', 'Calm', 'Clever', 'Cheerful', 'Daring', 'Eager', 'Friendly', 'Golden', 'Happy',
    'Honest', 'Jolly', 'Keen', 'Kind', 'Lively', 'Loyal', 'Lucky', 'Mellow', 'Merry', 'Modest',
    'Neat', 'Noble', 'Plucky', 'Polite', 'Proud', 'Ready', 'Silver', 'Sturdy', 'Tidy', 'Warm',
    'Wise', 'Witty'
  ])
union all
select 2, unnest(array[
    'Heron', 'Otter', 'Finch', 'Badger', 'Wren', 'Fox', 'Owl', 'Robin', 'Lynx', 'Swallow',
    'Beaver', 'Falcon', 'Hare', 'Ibis', 'Kestrel', 'Lark', 'Marten', 'Newt', 'Osprey', 'Puffin',
    'Quail', 'Raven', 'Seal', 'Tern', 'Vole', 'Walrus', 'Yak', 'Bison', 'Crane', 'Dolphin',
    'Egret', 'Ferret', 'Gecko', 'Grouse', 'Jay', 'Koala', 'Magpie', 'Moose', 'Panda', 'Stork'
  ]);

-- Anyone can get an address here, so these say nothing about a school.
insert into rowmate.public_email_providers (domain)
select unnest(array[
    'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
    'passport.com', 'yahoo.com', 'ymail.com', 'rocketmail.com', 'icloud.com', 'me.com',
    'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.net',
    'gmx.de', 'web.de', 'mail.com', 'email.com', 'zoho.com', 'zohomail.com', 'yandex.com',
    'yandex.ru', 'mail.ru', 'inbox.ru', 'bk.ru', 'list.ru', 'rambler.ru', 'qq.com',
    'foxmail.com', '163.com', '126.com', 'yeah.net', 'sina.com', 'sina.cn', 'naver.com',
    'daum.net', 'hanmail.net', 'fastmail.com', 'fastmail.fm', 'hey.com', 'tutanota.com',
    'tuta.com', 'tuta.io', 'duck.com', 'hushmail.com', 'comcast.net', 'xfinity.com',
    'verizon.net', 'att.net', 'sbcglobal.net', 'bellsouth.net', 'cox.net', 'charter.net',
    'spectrum.net', 'earthlink.net', 'juno.com', 'optonline.net', 'btinternet.com', 'sky.com',
    'virginmedia.com', 'orange.fr', 'free.fr', 'laposte.net', 'wanadoo.fr', 'sfr.fr',
    't-online.de', 'freenet.de', 'libero.it', 'mailinator.com', 'guerrillamail.com',
    'sharklasers.com', '10minutemail.com', 'temp-mail.org', 'tempmail.com', 'yopmail.com',
    'trashmail.com', 'maildrop.cc', 'getnada.com', 'dispostable.com', 'throwawaymail.com',
    'simplelogin.com', 'anonaddy.com'
  ]);

create function rowmate.squeeze(p_word text) returns text
language sql immutable strict set search_path = ''
return regexp_replace(p_word, '(.)\1+', '\1', 'g');

-- Strong swearing, with its usual endings.
insert into rowmate.blocked_words (word, squeezed)
select distinct word || ending, rowmate.squeeze(word || ending)
from unnest(array[
    'fuck', 'fucker', 'motherfucker', 'shit', 'bullshit', 'bitch', 'cunt', 'asshole',
    'dickhead', 'whore', 'slut', 'kys', 'arsehole', 'wanker', 'twat', 'douchebag', 'blowjob',
    'dildo', 'jerkoff', 'dumbass', 'jackass'
  ]) as word,
  unnest(array['', 's', 'es', 'ed', 'er', 'ers', 'ing', 'in', 'y']) as ending;

-- Slurs. Written in rot13, so that nobody has to read them to work on this file.
-- They only take a plural: "spicy" is a word too.
insert into rowmate.blocked_words (word, squeezed)
select distinct word || ending, rowmate.squeeze(word || ending)
from (
    select translate(
      slur,
      'abcdefghijklmnopqrstuvwxyz',
      'nopqrstuvwxyzabcdefghijklm'
    ) as word
    from unnest(array[
      'avttre', 'avttn', 'avttnm', 'snttbg', 'snt', 'genaal', 'genaavr', 'fcvp', 'puvax',
      'tbbx', 'xvxr', 'jrgonpx', 'gbjryurnq', 'entgurnq', 'cnxv', 'ornare', 'ergneq',
      'ergneqrq', 'enturnq', 'wvttnobb', 'qnexvr', 'tlccb', 'fuvgfxva', 'ubzb', 'yrfob'
    ]) as slur
  ) as slurs,
  unnest(array['', 's']) as ending
on conflict (word) do nothing;

-- Telling people to hurt themselves.
insert into rowmate.blocked_phrases (phrase)
select unnest(array[
    'kill yourself', 'kill your self', 'go die', 'hang yourself', 'neck yourself', 'end your
    life', 'drink bleach', 'end yourself', 'slit your wrists', 'nobody would miss you', 'no one
    would miss you', 'hope you die', 'you should die'
  ]);
