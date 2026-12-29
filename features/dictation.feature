Feature: Dictation practice
  As a learner
  I want to type what I hear
  So I can improve listening and spelling

  Scenario: Correct dictation answer
    Given the app is open
    When I start a Dictation session with custom text "Hello world."
    And I type "Hello world." as the dictation answer
    And I check the dictation answer
    Then I see dictation feedback "Correct"

  Scenario: Incorrect dictation answer shows feedback and can reveal answer
    Given the app is open
    When I start a Dictation session with custom text "Hello world."
    And I type "Hello there." as the dictation answer
    And I check the dictation answer
    Then I see dictation feedback "Incorrect"
    When I show the full dictation answer
    Then no masked words remain after showing the answer

  Scenario: Skip moves to next dictation item
    Given the app is open
    When I start a Dictation session with custom text "First sentence. Second sentence."
    And I skip the dictation sentence
    Then the dictation position shows sentence 2 of 2
