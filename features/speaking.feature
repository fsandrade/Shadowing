Feature: Speaking practice
  As a learner
  I want to repeat sentences aloud and get scored
  So I can improve pronunciation and recall

  Scenario: Spoken sentence is scored
    Given the app is open
    And fake speech will transcribe "Hello world"
    When I start a Speaking session with custom text "Hello world."
    And I play the current sentence
    Then I see a speaking score for the current sentence

  Scenario: Finish speaking session shows summary
    Given the app is open
    And fake speech will transcribe "Hello world"
    When I choose the "Speaking" practice kind
    And I choose the "Topic" source
    And I start the practice
    And I play the current sentence
    And I finish the session
    Then I see the session summary
    And the summary shows practice kind "Speaking"
