package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"

	"connectrpc.com/connect"
	"github.com/xlsft/harness/packages/client/agent"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/hooks"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/session"
	"github.com/xlsft/harness/packages/client/tools"
)

// Only the head is visible. Serialise publication with claims so two frontends
// cannot consume one card twice or observe the next one before its predecessor.
type questionQueue struct {
	mu    sync.Mutex
	cards []postedQuestion
}

type postedQuestion struct {
	card      *agentv1.Question
	questions []tools.Question
}

// PostQuestions queues a card owned by the live session, independent of the tool context.
func (ls *liveSession) PostQuestions(ctx context.Context, toolID string, qs []tools.Question) (string, error) {
	q := &ls.questions
	q.mu.Lock()
	defer q.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if err := ls.ctx.Err(); err != nil {
		return "", err
	}
	card := questionToProto(newUUID("q_"), toolID, qs)
	card.NonBlocking = true
	q.cards = append(q.cards, postedQuestion{card, qs})
	if len(q.cards) == 1 {
		ls.showQuestion(card)
	}
	return card.RequestId, nil
}

func (ls *liveSession) showQuestion(card *agentv1.Question) {
	ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_Question{Question: card}})
	ls.sess.Hooks.Fire(hooks.Notification, "question", hooks.Input{NotificationType: "question", Title: "Question", Message: card.Items[0].Question})
}

func (ls *liveSession) cancelQuestions() {
	q := &ls.questions
	q.mu.Lock()
	defer q.mu.Unlock()
	if len(q.cards) == 0 {
		return
	}
	ls.publish(questionResolved(q.cards[0].card.RequestId, "interrupt", tools.QuestionResponse{}))
	q.cards = nil
}

func (ls *liveSession) answerPosted(msg *agentv1.AnswerQuestionRequest) (*connect.Response[agentv1.AnswerQuestionResponse], error) {
	q := &ls.questions
	q.mu.Lock()
	defer q.mu.Unlock()
	id := msg.GetRequestId()
	if len(q.cards) == 0 || q.cards[0].card.RequestId != id || ls.ctx.Err() != nil {
		return nil, connect.NewError(connect.CodeNotFound, fmt.Errorf("no pending question %s", id))
	}
	current := q.cards[0]
	resp, err := questionResponse(msg, current.questions)
	if err != nil {
		return nil, err
	}
	if resp.Outcome == tools.QuestionMessage {
		resp.Message = ls.takeQueued(msg.GetMessageUuids())
		if len(resp.Message) == 0 {
			return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("no queued message to answer with"))
		}
	}
	// A tool receipt cannot be rewritten after the model has seen it.
	// Keep the answer on the active transcript branch for history replay.
	result := tools.QuestionResult(current.questions, resp)
	response, err := json.Marshal(result.Structured)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	if _, err := ls.sess.Transcript.Append(session.Entry{Type: session.TypeSystem, Subtype: session.SubtypeQuestionReply, Content: current.card.ToolUseId, ToolUseResult: result.Structured}); err != nil {
		ls.notice(agentv1.Notice_LEVEL_WARNING, "question_history", "Could not save the question response: "+err.Error())
	}
	q.cards[0] = postedQuestion{}
	q.cards = q.cards[1:]
	ls.publish(questionResolved(id, "local", resp))
	if len(q.cards) > 0 {
		ls.showQuestion(q.cards[0].card)
	}
	if resp.Outcome == tools.QuestionMessage {
		blocks := append([]llm.ContentBlock{llm.TextBlock("Reply to question " + id + ":")}, resp.Message...)
		ls.driver.Submit(newUUID("reply_"), blocks)
	} else {
		ls.sess.Agent.Remind(agent.ReminderQuestionReply, map[string]string{"id": id, "response": string(response)})
		ls.driver.Wake()
	}
	return connect.NewResponse(&agentv1.AnswerQuestionResponse{}), nil
}
