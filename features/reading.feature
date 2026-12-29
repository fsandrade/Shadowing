Feature: Reading practice
  As a learner
  I want to read a passage aloud
  So I can get feedback on the whole passage

  Scenario: Read a passage and see results
    Given the app is open
    And fake speech will transcribe "Hello world. This is my text."
    When I open Reading practice
    And I paste reading text "Hello world. This is my text."
    And I start reading aloud
    And I stop reading aloud
    Then I see reading results
