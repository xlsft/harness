package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"

	"connectrpc.com/connect"
	"github.com/xlsft/harness/packages/client/agent"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
)

var reactionName = regexp.MustCompile("^[a-z ]{1,32}$")

// Busy turns consume reminders at the next model boundary without scheduling another turn.
func (ls *liveSession) react(m *agentv1.SendUserMessageRequest) error {
	seq, emoji, name := m.GetReactionTurn(), m.GetReactionEmoji(), m.GetReactionName()
	if seq < 1 || len(m.GetContent()) != 0 || !reactionName.MatchString(name) || !validEmoji(emoji) {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("invalid reaction"))
	}
	ls.hub.mu.Lock()
	valid := seq <= int64(len(ls.hub.events)) && ls.hub.events[seq-1].GetTurnFinished() != nil
	ls.hub.mu.Unlock()
	if !valid {
		return connect.NewError(connect.CodeNotFound, errors.New("unknown turn"))
	}
	turn := fmt.Sprintf("turn%d", seq)
	ls.mu.Lock()
	if ls.reactions == nil {
		ls.reactions = make(map[int64]string)
	}
	previous := ls.reactions[seq]
	if previous == "" {
		ls.reactions[seq] = emoji
	}
	ls.mu.Unlock()
	if previous == emoji {
		return nil
	}
	if previous != "" {
		return connect.NewError(connect.CodeAlreadyExists, errors.New("turn already has a reaction"))
	}
	busy := ls.driver.Busy()
	ls.sess.Agent.Remind(agent.ReminderReaction, map[string]string{"emoji": emoji, "name": name})
	data, _ := json.Marshal(map[string]string{"turn": turn, "emoji": emoji})
	ls.notice(agentv1.Notice_LEVEL_INFO, "reaction", string(data))
	if !busy {
		ls.driver.Wake()
	}
	return nil
}

func validEmoji(emoji string) bool {
	switch emoji {
	case "👍", "👎", "❤", "🔥", "👏", "🤔", "😁", "😢", "🎉", "🤯":
		return true
	}
	return false
}
