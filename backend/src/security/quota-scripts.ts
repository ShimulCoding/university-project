// All keys belong to one explicit namespace. Version 2 does not reuse v1 state.
const registryCheck = `
local cap = tonumber(ARGV[2])
if not cap or cap < 1 or cap > 1000000 or cap ~= math.floor(cap) then error('QUOTA_INVALID_CAP') end
if redis.call('ZSCORE', KEYS[2], '__registry__') ~= 'inf' or redis.call('PTTL', KEYS[2]) ~= -1 or redis.call('PTTL', KEYS[3]) ~= -1 then error('QUOTA_INVALID_REGISTRY') end
local countText = redis.call('GET', KEYS[3])
if not countText or not (countText == '0' or string.match(countText, '^[1-9]%d*$')) then error('QUOTA_INVALID_REGISTRY') end
local slots = tonumber(countText)
if not slots or slots > cap or redis.call('ZCARD', KEYS[2]) ~= slots + 1 then error('QUOTA_INVALID_REGISTRY') end
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local root = string.sub(KEYS[2], 1, -9)
local function validMember(member)
 local policy, digest = string.match(member, '^([a-z][a-z0-9-]*):([a-f0-9]+)$')
 return policy and string.len(policy) >= 2 and string.len(policy) <= 32 and string.len(digest) == 64
end
local expired = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', now, 'LIMIT', 0, 32)
for _, member in ipairs(expired) do
 if not validMember(member) or redis.call('EXISTS', root .. member) ~= 0 then error('QUOTA_INVALID_EXPIRED_MEMBER') end
 redis.call('ZREM', KEYS[2], member)
 redis.call('DECR', KEYS[3])
 slots = slots - 1
end
local member = ARGV[3]
if not validMember(member) or KEYS[1] ~= root .. member then error('QUOTA_INVALID_MEMBER') end
local raw = redis.call('GET', KEYS[1])
local score = redis.call('ZSCORE', KEYS[2], member)
if not raw and score and tonumber(score) <= now then
 redis.call('ZREM', KEYS[2], member)
 redis.call('DECR', KEYS[3])
 slots = slots - 1
 score = false
end
if score and (not tonumber(score) or tonumber(score) ~= math.floor(tonumber(score)) or tonumber(score) > now + 900000) then error('QUOTA_INVALID_MEMBER_EXPIRY') end
`;

export const registryInit = `
local stored = redis.call('GET', KEYS[1])
if not stored then
 if redis.call('EXISTS', KEYS[2]) ~= 0 or redis.call('EXISTS', KEYS[3]) ~= 0 then error('QUOTA_ORPHAN_REGISTRY') end
 redis.call('SET', KEYS[3], '0')
 redis.call('ZADD', KEYS[2], '+inf', '__registry__')
 redis.call('SET', KEYS[1], ARGV[1])
 return 1
end
if stored ~= ARGV[1] then return redis.error_reply('QUOTA_CONFIGURATION') end
if redis.call('PTTL', KEYS[1]) ~= -1 or redis.call('PTTL', KEYS[2]) ~= -1 or redis.call('PTTL', KEYS[3]) ~= -1 or redis.call('ZSCORE', KEYS[2], '__registry__') ~= 'inf' then error('QUOTA_INVALID_REGISTRY') end
local countText = redis.call('GET', KEYS[3])
local n = tonumber(countText)
if not countText or not (countText == '0' or string.match(countText, '^[1-9]%d*$')) or not n or n > tonumber(ARGV[2]) or redis.call('ZCARD', KEYS[2]) ~= n + 1 then error('QUOTA_INVALID_REGISTRY') end
return 0`;

export const registryIncrement = registryCheck + `
local w = tonumber(ARGV[1])
local mode = ARGV[5]
if not w or w < 100 or w > 900000 or (mode ~= 'ordinary' and mode ~= 'lease' and mode ~= 'refund') then error('QUOTA_INVALID_OPERATION') end
local token, n
if raw then
 local ttl = redis.call('PTTL', KEYS[1])
 if not score or ttl <= 0 or ttl > w or redis.call('PEXPIRETIME', KEYS[1]) ~= tonumber(score) then error('QUOTA_INVALID_COUNTER_REGISTRY') end
 if mode == 'ordinary' then
  if not string.match(raw, '^[1-9]%d*$') then error('QUOTA_INVALID_COUNTER') end
  n = tonumber(raw)
 else
  -- Lua patterns have no alternation: parse then validate canonical count.
  local countText
  token, countText = string.match(raw, '^([a-f0-9]+):(%d+)$')
  if not token or string.len(token) ~= 32 or not (countText == '0' or string.match(countText, '^[1-9]%d*$')) then error('QUOTA_INVALID_LEASE') end
  n = tonumber(countText)
 end
 if not n or n < 0 or n > 2147483647 then error('QUOTA_INVALID_COUNTER') end
 if mode == 'refund' then
  if token ~= ARGV[4] or n == 0 then return 0 end
  redis.call('SET', KEYS[1], token .. ':' .. tostring(n - 1), 'KEEPTTL')
  return 1
 end
 if n < 2147483647 then n = n + 1 end
 redis.call('SET', KEYS[1], mode == 'ordinary' and tostring(n) or token .. ':' .. tostring(n), 'KEEPTTL')
 if mode == 'ordinary' then return {n, ttl} end
 return {n, ttl, token}
end
if score then error('QUOTA_ORPHAN_RESERVATION') end
if mode == 'refund' then return 0 end
if slots >= cap then return redis.error_reply('QUOTA_CARDINALITY') end
if mode == 'lease' and (string.len(ARGV[4]) ~= 32 or not string.match(ARGV[4], '^[a-f0-9]+$')) then error('QUOTA_INVALID_TOKEN') end
-- Reserve first. Errors retain conservative state; Lua never rolls writes back.
redis.call('INCR', KEYS[3])
redis.call('ZADD', KEYS[2], now + w, member)
redis.call('SET', KEYS[1], mode == 'ordinary' and '1' or ARGV[4] .. ':1', 'PXAT', now + w)
if mode == 'ordinary' then return {1, w} end
return {1, w, ARGV[4]}`;
