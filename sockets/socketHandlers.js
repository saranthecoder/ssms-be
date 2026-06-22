const activeQuizzes = new Map(); // pin -> quizState

module.exports = (io) => {
  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);

    // ----- ADMIN HOST EVENTS -----
    
    // Admin creates/starts a lobby
    socket.on('host-start-lobby', ({ quizId, batchId, title }) => {
      // Find if a pending lobby already exists for the quizId (created by early-joining student)
      let quizState = activeQuizzes.get(quizId);
      let pin;
      
      if (quizState) {
        // Clear cleanup timeout if it exists
        if (quizState.cleanupTimeout) {
          clearTimeout(quizState.cleanupTimeout);
          delete quizState.cleanupTimeout;
        }
        // If it exists, adopt it
        quizState.hostSocketId = socket.id;
        quizState.hostConnected = true;
        quizState.title = title;
        quizState.batchId = batchId;
        
        // Generate a 6-digit PIN if not already set
        if (!quizState.pin || quizState.pin === quizId) {
          do {
            pin = Math.floor(100000 + Math.random() * 900000).toString();
          } while (activeQuizzes.has(pin));
          quizState.pin = pin;
          activeQuizzes.set(pin, quizState);
        } else {
          pin = quizState.pin;
        }
      } else {
        // Generate a unique 6-digit PIN
        do {
          pin = Math.floor(100000 + Math.random() * 900000).toString();
        } while (activeQuizzes.has(pin));
        
        quizState = {
          pin,
          quizId,
          batchId,
          title,
          hostSocketId: socket.id,
          hostConnected: true,
          status: 'lobby', // lobby, active, leaderboard, finished
          currentQuestionIndex: -1,
          players: [],
          questions: [],
        };
        
        activeQuizzes.set(pin, quizState);
        activeQuizzes.set(quizId, quizState); // Support joining by quizId as well!
      }
      
      socket.join(pin);
      socket.join(quizId);
      
      socket.emit('lobby-created', { pin });
      console.log(`Lobby ${pin} (quizId: ${quizId}) created/adopted by ${socket.id} for batch ${batchId}`);
      
      // Notify host of any students already waiting
      if (quizState.players.length > 0) {
        socket.emit('player-joined', quizState.players);
      }
      
      // If host is reconnecting during an ongoing game, sync them up
      if (quizState.status === 'active' && quizState.questions && quizState.questions.length > 0) {
        socket.emit('new-question', {
          question: quizState.questions[quizState.currentQuestionIndex],
          questionIndex: quizState.currentQuestionIndex,
          totalQuestions: quizState.questions.length
        });
        // Also send current player answered state
        const answeredCount = quizState.players.filter(p => p.currentAnswerTime > 0).length;
        socket.emit('player-answered', { 
          totalAnswers: answeredCount,
          totalPlayers: quizState.players.length
        });
      } else if (quizState.status === 'leaderboard') {
        socket.emit('show-leaderboard', { leaderboard: getLeaderboard(quizState) });
      } else if (quizState.status === 'finished') {
        socket.emit('game-finished', { quizId: quizState.quizId, leaderboard: getLeaderboard(quizState) });
      }
    });

    // Admin starts the actual game
    socket.on('host-start-game', ({ pin, questions }) => {
      const quiz = activeQuizzes.get(pin);
      if (quiz && quiz.hostSocketId === socket.id) {
        quiz.status = 'active';
        quiz.questions = questions;
        quiz.currentQuestionIndex = 0;
        
        // Broadcast to all players in the room
        io.to(pin).emit('game-started');
        
        // Send the first question
        sendQuestion(pin, quiz);
      }
    });

    // Admin triggers next question
    socket.on('host-next-question', ({ pin }) => {
      const quiz = activeQuizzes.get(pin);
      if (quiz && quiz.hostSocketId === socket.id) {
        quiz.currentQuestionIndex += 1;
        
        if (quiz.currentQuestionIndex >= quiz.questions.length) {
          quiz.status = 'finished';
          io.to(pin).emit('game-finished', { quizId: quiz.quizId, leaderboard: getLeaderboard(quiz) });
        } else {
          quiz.status = 'active';
          sendQuestion(pin, quiz);
        }
      }
    });

    // Admin shows leaderboard for current question
    socket.on('host-show-leaderboard', ({ pin }) => {
      const quiz = activeQuizzes.get(pin);
      if (quiz && quiz.hostSocketId === socket.id) {
        showLeaderboard(quiz);
      }
    });

    // ----- STUDENT PLAYER EVENTS -----

    // Student global quiz listener (joins rooms for their batches)
    socket.on('student-listen-quizzes', async ({ studentId }) => {
      try {
        const Enrollment = require('../models/Enrollment');
        const enrollments = await Enrollment.find({ studentId, status: 'approved' });
        enrollments.forEach(enroll => {
          const roomName = `batch_${enroll.batchId}_quizzes`;
          socket.join(roomName);
          console.log(`Student ${studentId} joined quiz room ${roomName}`);
        });
      } catch (err) {
        console.error('Error in student-listen-quizzes:', err);
      }
    });

    // Student joins lobby
    socket.on('player-join', ({ pin, name, rollNumber, studentId }) => {
      if (!studentId) {
        return socket.emit('join-error', { message: 'Authentication error: user ID is missing. Please log in again.' });
      }
      if (!rollNumber) {
        return socket.emit('join-error', { message: 'Authentication error: roll number is missing. Please update your profile.' });
      }

      let quiz = activeQuizzes.get(pin);
      
      // If host hasn't created the lobby yet, create a pending lobby only if it's a valid quizId
      if (!quiz) {
        if (pin && pin.length !== 6) {
          quiz = {
            pin,
            quizId: pin,
            title: 'Waiting for Host...',
            hostSocketId: null,
            status: 'lobby',
            currentQuestionIndex: -1,
            players: [],
            questions: []
          };
          activeQuizzes.set(pin, quiz);
        } else {
          return socket.emit('join-error', { message: 'Invalid PIN or game has not started yet.' });
        }
      }
      
      if (quiz.status !== 'finished') {
        // Prevent duplicate player entries and support reconnection/refreshing
        const existingPlayer = quiz.players.find(p => p.studentId === studentId || (rollNumber && p.rollNumber === rollNumber));
        if (existingPlayer) {
          existingPlayer.socketId = socket.id;
          existingPlayer.connected = true;
          existingPlayer.name = name;
          existingPlayer.rollNumber = rollNumber;
        } else {
          quiz.players.push({
            socketId: socket.id,
            name,
            rollNumber,
            studentId,
            score: 0,
            currentAnswerTime: 0,
            connected: true
          });
        }
        
        socket.join(quiz.pin);
        socket.join(quiz.quizId);
        
        // Tell player they joined successfully
        socket.emit('joined-successfully', { title: quiz.title });
        
        // If host is already present, tell them a new player joined
        if (quiz.hostSocketId) {
          io.to(quiz.hostSocketId).emit('player-joined', quiz.players);
        }

        // If joining late, sync them up with current state
        if (quiz.status === 'active' || quiz.status === 'leaderboard') {
          socket.emit('game-started');
          if (quiz.status === 'active' && quiz.questions && quiz.questions.length > 0) {
            const q = quiz.questions[quiz.currentQuestionIndex];
            socket.emit('new-question', {
              text: q.text,
              options: q.options,
              timeLimit: q.timeLimit || 20,
              questionIndex: quiz.currentQuestionIndex,
              totalQuestions: quiz.questions.length
            });
          } else if (quiz.status === 'leaderboard') {
            socket.emit('show-leaderboard', { leaderboard: getLeaderboard(quiz) });
            
            // Re-emit their answer result so they can see their correct/wrong review screen!
            const currentQ = quiz.questions[quiz.currentQuestionIndex];
            const correctAnswerText = currentQ ? currentQ.options[currentQ.correctOption] : '';
            const sortedPlayers = [...quiz.players].sort((a, b) => b.score - a.score);
            const currentRank = sortedPlayers.findIndex(x => x.studentId === studentId) + 1;
            
            socket.emit('answer-result', {
              isCorrect: existingPlayer ? existingPlayer.lastAnswerCorrect || false : false,
              pointsEarned: existingPlayer ? existingPlayer.lastPointsEarned || 0 : 0,
              currentRank,
              correctAnswerText,
              correctOption: currentQ ? currentQ.correctOption : 0,
              selectedOption: (existingPlayer && existingPlayer.lastSelectedOption !== undefined) ? existingPlayer.lastSelectedOption : -1
            });
          }
        }
      } else {
        socket.emit('join-error', { message: 'The game has already finished. You cannot join now.' });
      }
    });

    // Student submits answer
    socket.on('player-submit-answer', ({ pin, answerIndex, timeTakenMs }) => {
      const quiz = activeQuizzes.get(pin);
      if (quiz && quiz.status === 'active') {
        const player = quiz.players.find(p => p.socketId === socket.id);
        const currentQ = quiz.questions[quiz.currentQuestionIndex];
        
        if (player && currentQ) {
          player.currentAnswerTime = timeTakenMs;
          player.lastSelectedOption = answerIndex;
          
          // Check if correct
          const isCorrect = answerIndex === currentQ.correctOption;
          let pointsEarned = 0;
          
          if (isCorrect) {
            // Speed points calculation (max 1000, drops to 500 based on time)
            const maxTime = currentQ.timeLimit * 1000 || 20000;
            const timeRatio = Math.max(0, maxTime - timeTakenMs) / maxTime;
            pointsEarned = 500 + Math.round(500 * timeRatio);
            player.score += pointsEarned;
          }

          // Store for when leaderboard is shown
          player.lastPointsEarned = pointsEarned;
          player.lastAnswerCorrect = isCorrect;
          
          // Acknowledge submission without revealing correct/wrong yet
          socket.emit('answer-acknowledged');

          // Notify host and students in lobby that this player answered (Live Tracker)
          const answeredCount = quiz.players.filter(p => p.currentAnswerTime > 0).length;
          
          const progressPayload = { 
            totalAnswers: answeredCount,
            totalPlayers: quiz.players.length
          };

          // Performance Optimization: Only broadcast to all players (the room) when:
          // 1. Room is small (<= 10 players)
          // 2. Count is a multiple of 5 (reduces thundering socket storm for 100+ players)
          // 3. Everyone has submitted
          if (quiz.players.length <= 10 || answeredCount % 5 === 0 || answeredCount === quiz.players.length) {
            io.to(quiz.pin).emit('player-answered', progressPayload);
          } else {
            // Keep host updated in real time directly to avoid lag
            if (quiz.hostSocketId) {
              io.to(quiz.hostSocketId).emit('player-answered', progressPayload);
            }
          }

          // If all active players have submitted, auto-trigger leaderboard results
          if (answeredCount >= quiz.players.length && quiz.players.length > 0) {
            showLeaderboard(quiz);
          }
        }
      }
    });

    // ----- DISCONNECT -----
    socket.on('disconnect', () => {
      console.log(`User disconnected: ${socket.id}`);
      
      // Check if it was a host
      for (const [pin, quiz] of activeQuizzes.entries()) {
        if (quiz.hostSocketId === socket.id) {
          // Host disconnected, don't delete immediately - give 15s grace period
          quiz.hostConnected = false;
          quiz.hostSocketId = null;
          
          if (quiz.cleanupTimeout) {
            clearTimeout(quiz.cleanupTimeout);
          }
          
          if (quiz.status === 'finished') {
            // Safe cleanup: If quiz is already finished, host exit is expected. Clean up without disturbing players
            console.log(`Host disconnected after game finished. Cleaning up quiz room ${pin}`);
            activeQuizzes.delete(pin);
            activeQuizzes.delete(quiz.quizId);
          } else {
            quiz.cleanupTimeout = setTimeout(() => {
              console.log(`Host failed to reconnect within grace period. Cleaning up quiz ${pin}`);
              io.to(pin).emit('host-disconnected');
              activeQuizzes.delete(pin);
              activeQuizzes.delete(quiz.quizId);
            }, 15000);
          }
          
          break;
        } else {
          // Check if it was a player
          const player = quiz.players.find(p => p.socketId === socket.id);
          if (player) {
            player.connected = false;
            
            // Only remove from players array if we are still in lobby status
            if (quiz.status === 'lobby') {
              quiz.players = quiz.players.filter(p => p.socketId !== socket.id);
              if (quiz.hostSocketId) {
                io.to(quiz.hostSocketId).emit('player-joined', quiz.players);
              }
            }
            break;
          }
        }
      }
    });

    // ----- BATCH CHAT EVENTS -----
    socket.on('join-batch-chat', (batchId) => {
      socket.join(`batch_${batchId}`);
      console.log(`User ${socket.id} joined chat room batch_${batchId}`);
    });

    socket.on('leave-batch-chat', (batchId) => {
      socket.leave(`batch_${batchId}`);
    });

    socket.on('send-chat-message', async (data) => {
      const { batchId, senderId, text, senderName, senderRole } = data;
      
      try {
        // Save to DB
        const Message = require('../models/Message');
        const newMessage = await Message.create({ batchId, senderId, text });
        
        // Broadcast to everyone in the room (including sender)
        io.to(`batch_${batchId}`).emit('chat-message-received', {
          _id: newMessage._id,
          batchId,
          text,
          createdAt: newMessage.createdAt,
          senderId: {
            _id: senderId,
            name: senderName,
            role: senderRole
          }
        });
      } catch (err) {
        console.error('Error saving chat message:', err);
      }
    });
  });

  // Helper functions
  function showLeaderboard(quiz) {
    if (!quiz || quiz.status !== 'active') return;
    
    quiz.status = 'leaderboard';
    io.to(quiz.pin).emit('show-leaderboard', { leaderboard: getLeaderboard(quiz) });

    // Send individual results to each player now
    const currentQ = quiz.questions[quiz.currentQuestionIndex];
    const correctAnswerText = currentQ ? currentQ.options[currentQ.correctOption] : '';
    
    const sortedPlayers = [...quiz.players].sort((a, b) => b.score - a.score);
    quiz.players.forEach(p => {
      const currentRank = sortedPlayers.findIndex(x => x.socketId === p.socketId) + 1;
      io.to(p.socketId).emit('answer-result', {
        isCorrect: p.lastAnswerCorrect || false,
        pointsEarned: p.lastPointsEarned || 0,
        currentRank,
        correctAnswerText,
        correctOption: currentQ ? currentQ.correctOption : 0,
        selectedOption: p.lastSelectedOption !== undefined ? p.lastSelectedOption : -1
      });
      // Do NOT reset here so they can reconnect and sync during intermediate leaderboard screen
    });
  }

  function sendQuestion(pin, quiz) {
    const q = quiz.questions[quiz.currentQuestionIndex];
    
    // Reset player answer times and question status
    quiz.players.forEach(p => {
      p.currentAnswerTime = 0;
      p.lastAnswerCorrect = null;
      p.lastPointsEarned = 0;
      p.lastSelectedOption = undefined;
    });
    
    // Send to host (with correct answer)
    io.to(quiz.hostSocketId).emit('new-question', {
      question: q,
      questionIndex: quiz.currentQuestionIndex,
      totalQuestions: quiz.questions.length
    });
    
    // Send to players (without correct answer)
    const playerQuestion = {
      text: q.text,
      options: q.options,
      timeLimit: q.timeLimit || 20,
      questionIndex: quiz.currentQuestionIndex,
      totalQuestions: quiz.questions.length
    };
    
    quiz.players.forEach(p => {
      io.to(p.socketId).emit('new-question', playerQuestion);
    });
  }

  function getLeaderboard(quiz) {
    // Sort players by score descending
    return [...quiz.players]
      .sort((a, b) => b.score - a.score)
      .slice(0, 5) // Top 5
      .map(p => ({
        name: p.name,
        rollNumber: p.rollNumber,
        score: p.score
      }));
  }
};
